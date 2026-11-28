use std::{
    io::{Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

const MAX_OUTPUT: usize = 2 * 1024 * 1024;

#[derive(Clone)]
pub struct OperationContext {
    cancelled: Arc<AtomicBool>,
    timeout: Duration,
}
impl Default for OperationContext {
    fn default() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
            timeout: Duration::from_secs(180),
        }
    }
}
impl OperationContext {
    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }
    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }
    pub fn with_timeout(timeout: Duration) -> Self {
        Self {
            timeout,
            ..Self::default()
        }
    }
    pub(crate) fn check(&self) -> Result<(), String> {
        if self.is_cancelled() {
            Err("Operation cancelled.".into())
        } else {
            Ok(())
        }
    }
}

fn capture(
    mut reader: impl Read + Send + 'static,
    limit: usize,
    overflow: Option<Arc<AtomicBool>>,
) -> mpsc::Receiver<Result<Vec<u8>, String>> {
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut saved = Vec::new();
        let mut buffer = [0_u8; 8192];
        let result = (|| {
            loop {
                let count = reader
                    .read(&mut buffer)
                    .map_err(|error| error.to_string())?;
                if count == 0 {
                    break;
                }
                let keep = count.min(limit.saturating_sub(saved.len()));
                saved.extend_from_slice(&buffer[..keep]);
                if keep < count
                    && let Some(flag) = &overflow
                {
                    flag.store(true, Ordering::Relaxed);
                }
            }
            Ok(saved)
        })();
        let _ = sender.send(result);
    });
    receiver
}

fn stop(child: &mut Child) {
    #[cfg(unix)]
    {
        unsafe extern "C" {
            fn kill(pid: i32, signal: i32) -> i32;
        }
        // The command starts its own process group, including hooks and SSH helpers.
        let group = -(child.id() as i32);
        unsafe {
            kill(group, 15);
        }
        thread::sleep(Duration::from_millis(150));
        unsafe {
            kill(group, 9);
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

pub(crate) fn run(
    root: &Path,
    args: &[&str],
    index: Option<&Path>,
    input: Option<&[u8]>,
    context: &OperationContext,
) -> Result<String, String> {
    context.check()?;
    let mut command = Command::new("git");
    command
        .args(["--no-pager", "--literal-pathspecs", "-C"])
        .arg(root)
        .args(["-c", "core.quotepath=false", "-c", "color.ui=false"])
        .args(args)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_EDITOR", "true")
        .env("LC_ALL", "C")
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(index) = index {
        command.env("GIT_INDEX_FILE", index);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Cannot start system Git: {error}. Check Git and PATH."))?;
    if let Some(input) = input {
        let bytes = input.to_vec();
        let mut stdin = child.stdin.take().ok_or("Cannot send Git input")?;
        thread::spawn(move || {
            let _ = stdin.write_all(&bytes);
        });
    }
    let overflow = Arc::new(AtomicBool::new(false));
    let out = capture(
        child.stdout.take().ok_or("Cannot capture Git output")?,
        MAX_OUTPUT,
        Some(overflow.clone()),
    );
    let err = capture(
        child
            .stderr
            .take()
            .ok_or("Cannot capture Git diagnostics")?,
        8192,
        None,
    );
    let start = Instant::now();
    let (mut output, mut diagnostics, mut status) = (None, None, None);
    loop {
        let reason = if context.is_cancelled() {
            Some("Operation cancelled.".to_string())
        } else if start.elapsed() >= context.timeout {
            Some(format!(
                "Git timed out after {} seconds. Check hooks, signing, network, or credentials and retry.",
                context.timeout.as_secs()
            ))
        } else if overflow.load(Ordering::Relaxed) {
            Some("Git output exceeds the 2 MiB preview limit.".to_string())
        } else {
            None
        };
        if let Some(reason) = reason {
            stop(&mut child);
            return Err(reason);
        }
        if output.is_none()
            && let Ok(value) = out.try_recv()
        {
            output = Some(value);
        }
        if diagnostics.is_none()
            && let Ok(value) = err.try_recv()
        {
            diagnostics = Some(value);
        }
        if status.is_none() {
            match child.try_wait() {
                Ok(value) => status = value,
                Err(error) => {
                    stop(&mut child);
                    return Err(error.to_string());
                }
            }
        }
        if status.is_some() && output.is_some() && diagnostics.is_some() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    if overflow.load(Ordering::Relaxed) {
        return Err("Git output exceeds the 2 MiB preview limit.".into());
    }
    let stdout = output.ok_or("Missing Git output")??;
    let stderr = diagnostics.ok_or("Missing Git diagnostics")??;
    if !status.ok_or("Missing Git status")?.success() {
        let diagnostic = String::from_utf8_lossy(&stderr).trim().to_string();
        let message = if diagnostic.is_empty() {
            String::from_utf8_lossy(&stdout).trim().to_string()
        } else {
            diagnostic
        };
        return Err(if message.is_empty() {
            format!(
                "Git {} failed. Check the repository hooks and configuration.",
                args.first().copied().unwrap_or("command")
            )
        } else {
            message
        });
    }
    String::from_utf8(stdout).map_err(|_| "Non-UTF-8 Git output is not supported yet.".into())
}
