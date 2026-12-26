"""Linux boundary tests; enable explicitly with FOODDIARY_RUNTIME_DOCKER_TESTS=1."""

import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import unittest
import uuid

import install_nginx_logrotate as installer
import blue_green as deployment


ROOT = Path(__file__).resolve().parents[2]
NGINX = "nginx:1.31.9-alpine@sha256:90b6bd2aec278b16b98221d64deb1d6d35d164567f507ab0716e6053878315aa"
RUNTIME = "mcr.microsoft.com/dotnet/aspnet:11.0-alpine@sha256:d39b72ad1534fa0faf52b488bffb0762df7ba269d120f0338713d4dda2a41bf5"
SDK = "mcr.microsoft.com/dotnet/sdk:11.0-alpine@sha256:52556c0fb9d0f609ae9aeab9efeeba96f4acc2f7038f7696f2235ccbdbb8e290"


def docker(*arguments, input=None, check=True, timeout=120):
    # Keep Linux stdin LF-only even when this test runs on Windows.
    result = subprocess.run(["docker", *arguments], input=input.encode("utf-8") if input is not None else None,
                            capture_output=True, timeout=timeout)
    result.stdout = result.stdout.decode("utf-8", errors="replace")
    result.stderr = result.stderr.decode("utf-8", errors="replace")
    if check and result.returncode:
        raise AssertionError(f"Docker fixture command failed: {arguments[0]}: {result.stderr[-1500:]}")
    return result


def wait_for(probe, message, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if probe():
            return
        time.sleep(0.1)
    raise AssertionError(message)


@unittest.skipUnless(os.environ.get("FOODDIARY_RUNTIME_DOCKER_TESTS") == "1", "Explicit Docker boundary suite")
class RuntimeDiagnosticsDockerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        docker("version", timeout=20)
        cls.temporary = tempfile.TemporaryDirectory(prefix="fooddiary-runtime-test-")
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.fixture = Path(cls.temporary.name)
        cls.tag = "fooddiary-runtime-fixture:" + uuid.uuid4().hex
        cls.addClassCleanup(lambda: docker("image", "rm", cls.tag, check=False))
        (cls.fixture / "Dockerfile").write_text(f"""FROM {SDK} AS build
RUN apk add --no-cache gcc musl-dev
WORKDIR /source
COPY Fixture.csproj Program.cs native-crash.c ./
RUN dotnet publish -c Release -o /fixture && cc -shared -fPIC -g -fasynchronous-unwind-tables -fno-omit-frame-pointer -o /fixture/native-crash.so native-crash.c
FROM {RUNTIME}
RUN apk add --no-cache logrotate gdb
COPY --from=build /fixture /fixture
WORKDIR /fixture
RUN cp FoodDiary.JobManager.dll FoodDiary.MailRelay.WebApi.dll && cp FoodDiary.JobManager.runtimeconfig.json FoodDiary.MailRelay.WebApi.runtimeconfig.json
ENTRYPOINT []
""", encoding="utf-8")
        (cls.fixture / "Fixture.csproj").write_text('''<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>
<OutputType>Exe</OutputType><TargetFramework>net11.0</TargetFramework>
<AssemblyName>FoodDiary.JobManager</AssemblyName>
</PropertyGroup></Project>''', encoding="utf-8")
        (cls.fixture / "Program.cs").write_text('''class Program {
    [System.Runtime.InteropServices.DllImport("/fixture/native-crash.so")]
    private static extern void crash();
    static void Main() {
        System.Console.WriteLine("fixture-ready");
        while (!System.IO.File.Exists("/tmp/crash")) System.Threading.Thread.Sleep(100);
        crash();
    }
}''', encoding="utf-8")
        (cls.fixture / "native-crash.c").write_text('''void crash(void) { *(volatile int *)0x123456789ULL = 1; }
''', encoding="utf-8")
        docker("build", "--tag", cls.tag, str(cls.fixture), timeout=600)

    def unique(self, suffix):
        return "fd-runtime-" + uuid.uuid4().hex + "-" + suffix

    def volume(self, *options):
        name = self.unique("volume")
        docker("volume", "create", *options, name)
        self.addCleanup(lambda: docker("volume", "rm", name, check=False))
        return name

    def container(self, *arguments):
        name = self.unique("container")
        self.addCleanup(lambda: docker("rm", "--force", name, check=False))
        docker("run", "--detach", "--name", name, *arguments)
        return name

    def nginx_case(self, managed, idle_vhosts=(), *, previous_managed=False, reload_after_rotation=False):
        logs = self.volume()
        vhosts = ("fooddiary", "fooddiary.admin", "fooddiary.storybook",
                  "fooddiary.techradar", "fooddiary.disabled-idn")
        hosts = [f"{name}.test" for name in vhosts]
        access_logs = [f"/var/log/nginx/{name}.access.log" for name in vhosts]
        error_logs = [f"/var/log/nginx/{name}.error.log" for name in vhosts]
        main_error_log = "/var/log/nginx/error.log"
        diagnostic_logs = [main_error_log, *error_logs]
        active_logs = access_logs + diagnostic_logs
        config = self.fixture / (self.unique("nginx") + ".conf")
        servers = "\n".join(f"""  server {{
    listen 8080;
    server_name {host};
    access_log {access};
    error_log {error};
    location / {{ return 200 'ok'; }}
    location /denied/ {{ deny all; }}
  }}""" for host, access, error in zip(hosts, access_logs, error_logs))
        config.write_text(f"""user nginx;
worker_processes 2;
error_log {main_error_log} notice;
events {{}}
http {{
  access_log off;
  server {{
    listen 8080;
    server_name main.test;
    location / {{ return 200 'ok'; }}
    location /denied/ {{ deny all; }}
  }}
{servers}
}}
""", encoding="utf-8")
        docker("run", "--rm", "-v", logs + ":/var/log/nginx", self.tag, "sh", "-c",
               'touch "$@" && chmod 0640 "$@"', "sh", *active_logs)
        nginx = self.container("--read-only", "--cap-drop=ALL", "--cap-add=CHOWN",
                               "--cap-add=SETUID", "--cap-add=SETGID", "--cap-add=NET_BIND_SERVICE",
                               "--security-opt=no-new-privileges:true", "--tmpfs", "/var/cache/nginx",
                               "--tmpfs", "/var/run", "-v", logs + ":/var/log/nginx",
                               "-v", str(config) + ":/etc/nginx/nginx.conf:ro", NGINX)
        def send_requests(marker, skip_denied=()):
            return docker("exec", nginx, "sh", "-c", '''
marker=$1
idle=$2
shift 2
for host do
    wget -q -O /dev/null --header "Host: $host" "http://127.0.0.1:8080/$marker" || exit 1
    case " $idle " in *" $host "*) continue;; esac
    denied=$(wget -S -O /dev/null --header "Host: $host" "http://127.0.0.1:8080/denied/$marker" 2>&1)
    printf '%s\n' "$denied" | grep -Fq ' 403 Forbidden' || exit 1
done
''', "sh", marker, " ".join(f"{name}.test" for name in skip_denied),
                          "main.test", *hosts, check=False).returncode == 0

        def all_logs_contain(marker, paths):
            return docker("exec", nginx, "sh", "-c", '''
marker=$1
shift
for path do grep -Fq "$marker" "$path" || exit 1; done
''', "sh", marker, *paths, check=False).returncode == 0

        wait_for(lambda: send_requests("before") and all_logs_contain("before", active_logs),
                 "Each virtual host must produce both kinds of log before rotation")
        if previous_managed:
            policy = installer.PREVIOUS_MANAGED_POLICY
        elif managed:
            policy = (ROOT / "scripts/deploy/nginx-logrotate.conf").read_text()
        else:
            policy = installer.LEGACY_POLICY
        # The host-like helper shares only the fixture PID namespace to deliver USR1.
        policy = policy.replace("/usr/bin/docker kill --signal=USR1 fooddiary-nginx-1 > /dev/null", "kill -USR1 1")
        policy = policy.replace("invoke-rc.d nginx rotate >/dev/null 2>&1", "kill -USR1 1")
        # Alpine's existing unprivileged account reproduces the foreign-owner
        # condition without depending on Debian's www-data UID database.
        policy = policy.replace("www-data adm", "nobody root").replace("root adm", "root root")
        idle_paths = sorted(f"/var/log/nginx/{name}.error.log" for name in idle_vhosts)
        idle_inodes = None
        for index in range(2 if managed else 1):
            docker("run", "--rm", "--pid=container:" + nginx, "-i", "-v", logs + ":/var/log/nginx",
                   self.tag, "sh", "-c", "umask 077; cat >/tmp/rotation; logrotate -f -s /tmp/state /tmp/rotation", input=policy)
            marker = "after-" + str(index)
            rotated_logs = [path + ".1" for path in active_logs]
            skip_denied = idle_vhosts if index == 0 else ()
            expected_writes = [path for path in active_logs if not skip_denied or path not in idle_paths]
            wait_for(lambda: send_requests(marker, skip_denied), "Nginx stopped serving during rotation")
            if managed:
                wait_for(lambda: all_logs_contain(marker, expected_writes) or
                         (send_requests(marker, skip_denied) and all_logs_contain(marker, expected_writes)),
                         "Each active access and error log must receive requests after rotation")
                rotated_sizes = docker("exec", nginx, "stat", "-c", "%s", *rotated_logs).stdout
                marker = f"new-files-only-{index}"
                self.assertTrue(send_requests(marker, skip_denied))
                self.assertTrue(all_logs_contain(marker, expected_writes))
                self.assertEqual(rotated_sizes, docker("exec", nginx, "stat", "-c", "%s", *rotated_logs).stdout)
                errors = docker("logs", nginx).stderr + docker(
                    "exec", nginx, "cat", *diagnostic_logs, *(path + ".1" for path in diagnostic_logs)
                ).stdout
                failed_paths = set(re.findall(r'open\(\) "([^"]+)" failed \(13: Permission denied\)', errors))
                expected_failures = set(idle_paths) if previous_managed and index == 1 else set()
                self.assertEqual(failed_paths, expected_failures, "Unexpected log reopen permission errors")
                if skip_denied:
                    sizes = docker("exec", nginx, "stat", "-c", "%s", *idle_paths).stdout.splitlines()
                    self.assertEqual(sizes, ["0"] * len(idle_paths))
                    idle_inodes = docker("exec", nginx, "stat", "-c", "%i", *idle_paths).stdout.splitlines()
                elif idle_paths:
                    current_inodes = docker("exec", nginx, "stat", "-c", "%i", *idle_paths).stdout.splitlines()
                    if previous_managed:
                        self.assertEqual(idle_inodes, current_inodes)
                    else:
                        archived_idle = [path + ".1" for path in idle_paths]
                        archived_inodes = docker("exec", nginx, "stat", "-c", "%i", *archived_idle).stdout.splitlines()
                        self.assertEqual(idle_inodes, archived_inodes)
                        for old_inode, current_inode in zip(idle_inodes, current_inodes):
                            self.assertNotEqual(old_inode, current_inode)
            else:
                wait_for(lambda: all_logs_contain(marker, rotated_logs),
                         "Legacy policy did not reproduce stale-file writes")
                self.assertFalse(all_logs_contain(marker, active_logs))
                errors = docker("logs", nginx).stderr
                errors += docker("exec", nginx, "cat", *(path + ".1" for path in diagnostic_logs)).stdout
                self.assertIn("Permission denied", errors)

        if reload_after_rotation:
            archives_before = docker("exec", nginx, "stat", "-c", "%u:%g:%a", *rotated_logs).stdout
            started_before = docker("inspect", "--format", "{{.State.StartedAt}}", nginx).stdout
            denied = docker("exec", nginx, "nginx", "-t", check=False)
            self.assertNotEqual(denied.returncode, 0, "Worker-owned logs must reproduce the hardened master's failure.")
            self.assertIn("Permission denied", denied.stderr)
            config.write_text(config.read_text().replace("return 200 'ok';", "return 200 'reloaded';"), encoding="utf-8")
            owner = self
            class FixtureDeployment(deployment.Deployment):
                def running(self, service):
                    owner.assertEqual(service, "nginx")
                    return nginx

                def compose(self, *arguments, **kwargs):
                    owner.assertEqual(arguments[:3], ("exec", "-T", "nginx"))
                    return docker("exec", nginx, *arguments[3:], **kwargs)

                def run(self, *arguments, **kwargs):
                    owner.assertEqual(arguments, ("docker", "kill", "--signal=HUP", nginx))
                    return docker(*arguments[1:], **kwargs)

            FixtureDeployment(self.fixture).reload({"mode": "overlap"})
            wait_for(lambda: docker("exec", nginx, "wget", "-qO-", "--header", "Host: main.test",
                                   "http://127.0.0.1:8080/reload-proof", check=False).stdout == "reloaded",
                     "The existing hardened Nginx master did not apply the new configuration")
            self.assertEqual(archives_before, docker("exec", nginx, "stat", "-c", "%u:%g:%a", *rotated_logs).stdout)
            self.assertEqual(started_before, docker("inspect", "--format", "{{.State.StartedAt}}", nginx).stdout)

    def test_hardened_nginx_reload_after_rotation(self):
        self.nginx_case(True, reload_after_rotation=True)

    def test_legacy_rotation_reproduces_permission_failure(self):
        self.nginx_case(False)

    def test_managed_rotation_reopens_files_twice(self):
        self.nginx_case(True)

    def test_previous_rotation_reproduces_reopen_error_for_idle_vhosts(self):
        self.nginx_case(True, idle_vhosts=("fooddiary.storybook", "fooddiary.disabled-idn"), previous_managed=True)

    def test_managed_rotation_reopens_empty_error_logs(self):
        self.nginx_case(True, idle_vhosts=("fooddiary.storybook", "fooddiary.disabled-idn"))

    def test_native_capture_survives_restart_and_storage_is_bounded(self):
        self.check_native_capture("job-manager", "JOB_MANAGER_IMAGE_REF", "jobs")

    def test_mail_relay_native_capture_survives_restart_and_storage_is_bounded(self):
        self.check_native_capture("mail-relay", "MAIL_RELAY_IMAGE_REF", "backend")

    def check_native_capture(self, service, image_key, profile):
        project = self.unique("compose")
        base = self.fixture / "compose.yml"
        base.write_text(f'''services:
  {service}:
    image: ${{{image_key}}}
    read_only: true
    cap_drop: [ALL]
    security_opt: [no-new-privileges:true]
    tmpfs: [/tmp:size=32m]
''', encoding="utf-8")
        compose = ["compose", "--project-directory", str(ROOT), "--project-name", project,
                   "-f", str(base), "-f", str(ROOT / f"docker-compose.{service}-diagnostics.yml"), "--profile", profile]
        previous_image = os.environ.get(image_key)
        os.environ[image_key] = self.tag
        def cleanup():
            try:
                docker(*compose, "down", "--volumes", check=False)
            finally:
                if previous_image is None:
                    os.environ.pop(image_key, None)
                else:
                    os.environ[image_key] = previous_image
        self.addCleanup(cleanup)
        docker(*compose, "up", "--detach", "--wait", timeout=90)
        keeper = docker(*compose, "ps", "--quiet", service + "-diagnostics-retention").stdout.strip()
        app = docker(*compose, "ps", "--quiet", service).stdout.strip()
        self.assertTrue(keeper)
        self.assertTrue(app)
        directory = f"/var/lib/fooddiary/{service}-crashdumps"
        control = f"/opt/fooddiary/{service}-diagnostics.sh"
        wait_for(lambda: "fixture-ready" in docker("logs", app).stdout, "Managed fixture did not start")
        docker("exec", app, "test", "-f", "/fixture/native-crash.so")
        docker("exec", app, "touch", "/tmp/crash")
        wait_for(lambda: docker("inspect", "--format", "{{.State.Running}}", app).stdout.strip() == "false",
                 "Native crash did not terminate", timeout=90)
        inventory = docker("exec", keeper, "sh", "-c", "find '" + directory + "' -name '*.crashreport.json'").stdout.splitlines()
        self.assertEqual(1, len(inventory), "Native crash must produce an actual report, not just configuration")
        # Synthetic fixtures only. Production artifacts must never enter CI or logs.
        report = json.loads(docker("exec", keeper, "cat", inventory[0]).stdout)
        threads = report.get("payload", {}).get("threads", [])
        self.assertTrue(threads, "Crash report must contain thread data")
        # A native fault can occur inside the loader before the test library's
        # entrypoint. Require the crashing thread's native frames, not its symbol.
        crashed_threads = [thread for thread in threads if str(thread.get("crashed")).lower() == "true"]
        native_frames = [frame for thread in crashed_threads for frame in thread.get("stack_frames", [])
                         if str(frame.get("is_managed")).lower() == "false"]
        self.assertTrue(native_frames, "The crashing thread must retain native frames")
        dump = inventory[0].removesuffix(".crashreport.json")
        size = int(docker("exec", keeper, "stat", "-c", "%s", dump).stdout)
        self.assertGreater(size, 4096)
        backtrace = docker("exec", keeper, "gdb", "--batch", "--nx", "-iex", "set auto-load off",
                           "/usr/share/dotnet/dotnet", dump, "-ex", "bt 5")
        self.assertIn("#0", backtrace.stdout, "A native debugger must read an actual core backtrace")
        print(f"Synthetic native capture: {size} dump bytes, {len(native_frames)} native frames.", flush=True)
        self.assertEqual("600", docker("exec", keeper, "stat", "-c", "%a", dump).stdout.strip())
        docker("start", app)
        wait_for(lambda: docker("inspect", "--format", "{{.State.Running}}", app).stdout.strip() == "true",
                 "Application fixture did not restart")
        self.assertEqual(size, int(docker("exec", keeper, "stat", "-c", "%s", dump).stdout))
        # Only the owned diagnostic filesystem is filled. The app's /tmp stays usable.
        fill = docker("exec", app, "sh", "-c", "dd if=/dev/zero of='" + directory + "/capacity-probe' bs=1M count=300 2>/dev/null", check=False)
        self.assertNotEqual(0, fill.returncode)
        self.assertEqual(0, docker("exec", app, "sh", "-c", "echo healthy >/tmp/application-probe", check=False).returncode)
        docker("exec", keeper, "rm", directory + "/capacity-probe")
        docker("exec", keeper, "sh", "-c", "for n in 1 2 3 4 5 6; do touch '" + directory + "/" + service + ".100.'\"$n\"; done; touch -t 202001010000 '" + directory + "/" + service + ".expired'")
        docker("exec", keeper, "sh", control, "prune", service)
        remaining = docker("exec", keeper, "sh", "-c", "find '" + directory + "' -name '" + service + ".*' -type f").stdout.splitlines()
        self.assertEqual(len(remaining), 4)
        self.assertFalse(any("expired" in path for path in remaining))


if __name__ == "__main__":
    unittest.main()
