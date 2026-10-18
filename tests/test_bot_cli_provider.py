from __future__ import annotations

import asyncio
import sys
import time
from pathlib import Path
from typing import Optional

import pytest

from ComfyReel.bot import _cli_provider
from ComfyReel.bot._cli_common import CliStreamParser, run_cli_turn, run_command
from ComfyReel.bot._cli_provider import CliProvider, find_cli, npm_argv
from ComfyReel.bot.providers import ProviderCaps, TurnHandle


class _Cli(CliProvider):
    id = "fake-cli"
    exe = "fake"

    def __init__(self, argv: Optional[list[str]], **kw) -> None:
        super().__init__(**kw)
        self.argv = argv
        self.calls = 0

    def command(self) -> Optional[list[str]]:
        self.calls += 1
        return self.argv

    def capabilities(self) -> ProviderCaps:
        return ProviderCaps()

    async def send(self, turn, emit, handle):
        raise NotImplementedError


class TestFindCli:
    def test_windows_prefers_exe(self, monkeypatch):
        monkeypatch.setattr(_cli_provider.sys, "platform", "win32")
        monkeypatch.setattr(_cli_provider.shutil, "which", lambda name: f"C:/bin/{name}")
        assert find_cli("tool") == "C:/bin/tool.exe"

    def test_falls_back_to_home_candidates(self, monkeypatch, tmp_path):
        monkeypatch.setattr(_cli_provider.sys, "platform", "linux")
        monkeypatch.setattr(_cli_provider.shutil, "which", lambda name: None)
        monkeypatch.setattr(Path, "home", lambda: tmp_path)
        exe = tmp_path / ".npm-global" / "bin" / "tool"
        exe.parent.mkdir(parents=True)
        exe.write_text("")
        assert find_cli("tool") == str(exe)

    def test_extra_candidates_come_first(self, monkeypatch, tmp_path):
        monkeypatch.setattr(_cli_provider.sys, "platform", "linux")
        monkeypatch.setattr(_cli_provider.shutil, "which", lambda name: None)
        monkeypatch.setattr(Path, "home", lambda: tmp_path)
        extra = tmp_path / "app" / "tool"
        extra.parent.mkdir()
        extra.write_text("")
        (tmp_path / ".local" / "bin").mkdir(parents=True)
        (tmp_path / ".local" / "bin" / "tool").write_text("")
        assert find_cli("tool", extra) == str(extra)

    def test_none_when_missing(self, monkeypatch, tmp_path):
        monkeypatch.setattr(_cli_provider.shutil, "which", lambda name: None)
        monkeypatch.setattr(Path, "home", lambda: tmp_path)
        assert find_cli("surely-not-installed-tool") is None


class TestNpmArgv:
    def test_runs_the_package_script_with_node(self, monkeypatch, tmp_path):
        monkeypatch.setattr(_cli_provider.sys, "platform", "win32")
        monkeypatch.setattr(_cli_provider.shutil, "which", lambda name: "node.exe")
        script = tmp_path / "node_modules" / "@scope" / "pkg" / "cli.js"
        script.parent.mkdir(parents=True)
        script.write_text("")
        assert npm_argv(str(tmp_path / "tool.cmd"), "@scope/pkg", "cli.js") == ["node.exe", str(script)]

    def test_falls_back_to_the_cmd_shim(self, monkeypatch, tmp_path):
        monkeypatch.setattr(_cli_provider.sys, "platform", "win32")
        monkeypatch.setattr(_cli_provider.shutil, "which", lambda name: None)
        (tmp_path / "tool.cmd").write_text("")
        assert npm_argv(str(tmp_path / "tool"), "pkg", "cli.js") == ["cmd.exe", "/d", "/s", "/c", str(tmp_path / "tool.cmd")]

    @pytest.mark.parametrize("platform,name", [("linux", "tool"), ("win32", "tool.exe")])
    def test_native_binaries_run_directly(self, monkeypatch, platform, name):
        monkeypatch.setattr(_cli_provider.sys, "platform", platform)
        assert npm_argv(name, "pkg", "cli.js") == [name]


class TestProbe:
    async def test_reports_version_and_caches(self):
        provider = _Cli([sys.executable, "-c", "print('9.9.9')"], home_dir=".")
        status = await provider.probe()
        assert status.available and status.version == "9.9.9"
        assert await provider.probe() is status
        assert provider.calls == 1

    async def test_missing_executable(self):
        status = await _Cli(None, home_dir=".").probe()
        assert not status.available
        assert status.detail == "fake executable not found"

    async def test_version_timeout_reports_unavailable(self, monkeypatch):
        monkeypatch.setattr(_cli_provider, "VERSION_TIMEOUT_S", 0.5)
        provider = _Cli([sys.executable, "-c", "import time; time.sleep(30)"], home_dir=".")
        started = time.monotonic()
        status = await provider.probe()
        assert not status.available
        assert time.monotonic() - started < 10

    def test_argv_raises_without_executable(self):
        with pytest.raises(RuntimeError, match="fake executable not found"):
            _Cli(None, home_dir=".")._argv()

    def test_resolve_home_creates_the_folder(self, tmp_path):
        home = tmp_path / "a" / "b"
        assert _Cli(None, home_dir=str(home))._resolve_home() == str(home)
        assert home.is_dir()


async def test_run_command_kills_on_timeout():
    started = time.monotonic()
    with pytest.raises(asyncio.TimeoutError):
        await run_command([sys.executable, "-c", "import time; time.sleep(30)"], timeout=0.5)
    assert time.monotonic() - started < 10


async def test_cancelled_turn_kills_the_process(tmp_path):
    handle = TurnHandle()

    async def emit(ev):
        pass

    task = asyncio.create_task(run_cli_turn(
        [sys.executable, "-c", "import time; time.sleep(30)"], cwd=str(tmp_path), env=None,
        emit=emit, handle=handle, parser=CliStreamParser()))
    while handle.process is None:
        await asyncio.sleep(0.05)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert handle.process.returncode is not None
