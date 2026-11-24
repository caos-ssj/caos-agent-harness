"""Standalone opaque-box Playwright WebGL E2E verification script for Paso 4C.

Run against a running caos-harness server:
    python3 tests/e2e_paso4c.py --url http://127.0.0.1:8797 --verify-only
    python3 tests/e2e_paso4c.py --url http://127.0.0.1:8797 --vulkan --require-hardware
"""
from __future__ import annotations

import argparse
import json
import re
import struct
import sys
import time
import urllib.parse
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from playwright.sync_api import ConsoleMessage, Page, Response, sync_playwright

SWIFTSHADER_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
]

VULKAN_ARGS = [
    "--use-gl=angle",
    "--use-angle=vulkan",
    "--enable-features=Vulkan",
    "--ignore-gpu-blocklist",
]

VIEWPORT = {"width": 1520, "height": 940}
SIM_LABEL_RE = re.compile(r"SIMULATED", re.IGNORECASE)


@dataclass
class RunReport:
    url: str
    checks: list[dict[str, Any]] = field(default_factory=list)
    console_errors: list[str] = field(default_factory=list)
    page_errors: list[str] = field(default_factory=list)
    http_errors: list[str] = field(default_factory=list)

    def record(self, name: str, passed: bool, detail: str) -> None:
        self.checks.append({"name": name, "passed": passed, "detail": detail})
        status = "PASS" if passed else "FAIL"
        print(f"[{status}] {name}: {detail}")

    @property
    def ok(self) -> bool:
        return (
            all(c["passed"] for c in self.checks)
            and not self.console_errors
            and not self.page_errors
            and not self.http_errors
        )


def decode_png_idat(png_bytes: bytes) -> tuple[int, int, bytes]:
    if not png_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Not a valid PNG byte stream")
    pos = 8
    width = 0
    height = 0
    idat_chunks: list[bytes] = []
    while pos + 8 <= len(png_bytes):
        length, ctype = struct.unpack(">I4s", png_bytes[pos : pos + 8])
        chunk_data = png_bytes[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height = struct.unpack(">II", chunk_data[:8])
        elif ctype == b"IDAT":
            idat_chunks.append(chunk_data)
        elif ctype == b"IEND":
            break
    if not width or not height or not idat_chunks:
        raise ValueError("Incomplete PNG image data")
    return width, height, zlib.decompress(b"".join(idat_chunks))


def count_unique_pixel_samples(raw_idat: bytes, sample_count: int = 1800) -> int:
    if len(raw_idat) < 16:
        return 0
    stride = max(4, (len(raw_idat) // sample_count) & ~3)
    samples = {raw_idat[i : i + 4] for i in range(1, len(raw_idat) - 4, stride)}
    return len(samples)


def byte_diff_ratio(raw_a: bytes, raw_b: bytes) -> float:
    if len(raw_a) != len(raw_b) or not raw_a:
        return 1.0
    step = max(1, len(raw_a) // 40000)
    diffs = 0
    total = 0
    for i in range(0, len(raw_a), step):
        total += 1
        if raw_a[i] != raw_b[i]:
            diffs += 1
    return diffs / max(1, total)


def attach_error_listeners(page: Page, report: RunReport) -> None:
    def on_console(msg: ConsoleMessage) -> None:
        if msg.type == "error":
            report.console_errors.append(msg.text)

    def on_page_error(exc: Exception) -> None:
        report.page_errors.append(str(exc))

    def on_response(resp: Response) -> None:
        if resp.status >= 400 and "/api/events" not in resp.url:
            report.http_errors.append(f"{resp.status} {resp.url}")

    page.on("console", on_console)
    page.on("pageerror", on_page_error)
    page.on("response", on_response)


def build_url(base_url: str, **params: str) -> str:
    parsed = urllib.parse.urlparse(base_url)
    query = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
    for k, v in params.items():
        query[k] = [v]
    encoded = urllib.parse.urlencode(query, doseq=True)
    return urllib.parse.urlunparse(parsed._replace(query=encoded))


def wait_for_scene_ready(page: Page, timeout_ms: int = 25000) -> None:
    page.wait_for_load_state("networkidle", timeout=timeout_ms)
    page.wait_for_selector(".spike", state="visible", timeout=timeout_ms)
    page.wait_for_selector(".spike-canvas canvas", state="visible", timeout=timeout_ms)
    page.wait_for_selector(".spike-canvas[data-room-ready='true']", timeout=timeout_ms)
    page.evaluate("() => document.fonts.ready")
    page.wait_for_timeout(450)


def verify_2d_default(page: Page, base_url: str, report: RunReport) -> None:
    page.goto(base_url, wait_until="networkidle", timeout=25000)
    page.wait_for_selector(".app .topbar", state="visible", timeout=15000)
    spike_count = page.locator(".spike").count()
    btn_3d = page.locator("[data-testid='switch-to-3d']")
    btn_3d_visible = btn_3d.is_visible()

    office_tab = page.locator("[data-tab='office']")
    office_tab.click()
    page.wait_for_selector("text=Sala local · próxima apertura", state="visible", timeout=10000)
    lab_btn_visible = page.locator("button:has-text('Laboratorio 3D')").is_visible()

    report.record(
        "2d_default_and_preserved_office",
        spike_count == 0 and btn_3d_visible and lab_btn_visible,
        f"spike_count={spike_count}, switch-to-3d={btn_3d_visible}, lab3d_btn={lab_btn_visible}",
    )


def open_settings(page: Page) -> None:
    if page.locator("[data-testid='settings-menu']").count() == 0:
        page.locator("[data-testid='settings-toggle']").click()
        page.wait_for_selector("[data-testid='settings-menu']", state="visible", timeout=10000)


def verify_switcher_and_layout(page: Page, report: RunReport) -> None:
    page.locator("[data-testid='switch-to-3d']").click()
    wait_for_scene_ready(page)
    has_param = "prueba3d=1" in page.url
    open_settings(page)

    layout = page.evaluate(
        """() => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const checkBox = (sel) => {
                const el = document.querySelector(sel);
                if (!el) return { found: false, ok: false };
                const r = el.getBoundingClientRect();
                return {
                    found: true,
                    ok: r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= vw && r.top >= 0 && r.bottom <= vh,
                    right: r.right,
                };
            };
            const vistas = document.querySelector('.lab-equipment-bar');
            const vistasNoOverflow = vistas ? vistas.scrollWidth <= vistas.clientWidth + 1 : false;
            return {
                vw,
                switch2d: checkBox('[data-testid="switch-to-2d"]'),
                openBrowser: Array.from(document.querySelectorAll('.lab-settings-pop button')).some(b => b.textContent?.includes('Open in browser')),
                simLocalBtn: checkBox('[data-testid="sim-local-toggle"]'),
                rotulo: checkBox('.lab-equipment-bar button[data-vista="bandeja"]'),
                vistasNoOverflow,
            };
        }"""
    )

    canvas = page.locator(".spike-canvas canvas").first
    _, _, raw_idat = decode_png_idat(canvas.screenshot(type="png"))
    unique_samples = count_unique_pixel_samples(raw_idat)

    in_app_ok = (
        has_param
        and layout["switch2d"]["ok"]
        and layout["openBrowser"]
        and layout["simLocalBtn"]["ok"]
        and layout["rotulo"]["ok"]
        and layout["vistasNoOverflow"]
        and unique_samples > 12
    )
    report.record(
        "switcher_2d_to_3d_and_1520_layout",
        in_app_ok,
        f"url_ok={has_param}, ultimo_de_la_barra={layout['rotulo']}, vistas_no_overflow={layout['vistasNoOverflow']}, unique_samples={unique_samples}",
    )

    # Switch back 3D -> 2D and re-enter 3D to confirm clean Scene.dispose() and WebGL re-init
    page.locator("[data-testid='switch-to-2d']").click()
    page.wait_for_selector(".topbar", state="visible", timeout=15000)
    spike_gone = page.locator(".spike").count() == 0
    parsed_q = urllib.parse.parse_qs(urllib.parse.urlparse(page.url).query)
    param_removed = "prueba3d" not in parsed_q

    page.locator("[data-testid='switch-to-3d']").click()
    wait_for_scene_ready(page)
    _, _, raw_reenter = decode_png_idat(page.locator(".spike-canvas canvas").first.screenshot(type="png"))
    reenter_samples = count_unique_pixel_samples(raw_reenter)

    report.record(
        "switcher_3d_to_2d_and_reenter",
        spike_gone and param_removed and reenter_samples > 12,
        f"spike_gone={spike_gone}, param_removed={param_removed}, reenter_samples={reenter_samples}",
    )


def verify_direct_query_entry(page: Page, base_url: str, report: RunReport) -> None:
    target = build_url(base_url, prueba3d="1", calidad="media", sim="1", vista="noche")
    page.goto(target, wait_until="domcontentloaded", timeout=25000)
    wait_for_scene_ready(page)
    open_settings(page)
    info = page.evaluate(
        """() => {
            const spike = document.querySelector('.spike');
            const badge = document.querySelector('[data-testid="sim-badge"]');
            const mediaBtn = document.querySelector('[data-quality-btn="media"]');
            return {
                simMode: spike?.getAttribute('data-sim-mode'),
                vista: spike?.getAttribute('data-vista-active'),
                mediaPressed: mediaBtn?.getAttribute('aria-pressed'),
                badgeVisible: Boolean(badge && getComputedStyle(badge).display !== 'none'),
                badgeText: (badge?.textContent || '').trim(),
            };
        }"""
    )
    ok = (
        info["simMode"] == "true"
        and info["vista"] == "noche"
        and info["mediaPressed"] == "true"
        and info["badgeVisible"]
        and bool(SIM_LABEL_RE.search(info["badgeText"]))
    )
    report.record("direct_prueba3d_query_params", ok, json.dumps(info, ensure_ascii=False))


def verify_live_and_sim_local(page: Page, base_url: str, report: RunReport) -> None:
    page.goto(build_url(base_url, prueba3d="1"), wait_until="domcontentloaded", timeout=25000)
    wait_for_scene_ready(page)

    endpoints_ok = True
    for ep in ("api/state", "api/office/presence", "api/providers", "api/run/overview"):
        resp = page.request.get(urllib.parse.urljoin(base_url.rstrip("/") + "/", ep))
        if resp.status != 200:
            endpoints_ok = False
            break

    initial = page.evaluate(
        """() => {
            const s = document.querySelector('.spike');
            return {
                simMode: s?.getAttribute('data-sim-mode'),
                simLocal: s?.getAttribute('data-sim-local'),
            };
        }"""
    )

    open_settings(page)
    toggle = page.locator("[data-testid='sim-local-toggle']")
    toggle.click()
    page.wait_for_selector(".spike[data-sim-local='true']", timeout=10000)
    page.wait_for_selector("[data-testid='sim-badge']", state="visible", timeout=10000)

    active = page.evaluate(
        """() => {
            const s = document.querySelector('.spike');
            const b = document.querySelector('[data-testid="sim-badge"]');
            const t = document.querySelector('[data-testid="sim-local-toggle"]');
            return {
                simMode: s?.getAttribute('data-sim-mode'),
                simLocal: s?.getAttribute('data-sim-local'),
                pressed: t?.getAttribute('aria-pressed'),
                badgeText: (b?.textContent || '').trim(),
            };
        }"""
    )

    # Also verify .spike-panel does not overlap the header at 1520x940
    page.locator("[data-puesto='claude']").click()
    page.wait_for_selector(".spike-panel", state="visible", timeout=10000)
    panel_clear = page.evaluate(
        """() => {
            const vistas = document.querySelector('.spike-header')?.getBoundingClientRect();
            const panel = document.querySelector('.spike-panel')?.getBoundingClientRect();
            return Boolean(vistas && panel && panel.top >= vistas.bottom - 1);
        }"""
    )
    page.locator(".spike-panel .spike-close").click()

    open_settings(page)
    toggle.click()
    page.wait_for_selector(".spike[data-sim-local='false']", timeout=10000)

    ok = (
        endpoints_ok
        and initial["simMode"] == "false"
        and initial["simLocal"] == "false"
        and active["simMode"] == "false"
        and active["simLocal"] == "true"
        and active["pressed"] == "true"
        and bool(SIM_LABEL_RE.search(active["badgeText"]))
        and panel_clear
    )
    report.record(
        "live_and_sim_local_isolation",
        ok,
        f"endpoints={endpoints_ok}, active={active}, panel_clear={panel_clear}",
    )


def _wait_for_quality_sample(page: Page, expected_quality: str, timeout_s: float = 12.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        sample = page.evaluate(
            """() => {
                const aside = document.querySelector('.spike-perf');
                const raw = aside?.getAttribute('data-sample');
                const perf = window.__caosPerf || null;
                if (!raw || !perf) return null;
                try {
                    const parsed = JSON.parse(raw);
                    return { parsed, perf };
                } catch {
                    return null;
                }
            }"""
        )
        if sample:
            q_perf = (sample["perf"].get("quality") or {}).get("level")
            if q_perf == expected_quality:
                return sample
        page.wait_for_timeout(350)
    raise TimeoutError(f"Timed out waiting for Panel P sample at quality={expected_quality}")


def verify_panel_p_draw_calls(page: Page, require_hardware: bool, report: RunReport) -> None:
    page.keyboard.press("p")
    page.wait_for_selector(".spike-perf", state="visible", timeout=10000)

    results: dict[str, Any] = {}
    ok = True
    for level in ("media", "alta"):
        open_settings(page)
        page.locator(f"[data-quality-btn='{level}']").click()
        page.wait_for_timeout(1800)
        data = _wait_for_quality_sample(page, level, timeout_s=12.0)
        parsed = data["parsed"]
        perf = data["perf"]
        calls = parsed.get("calls") if parsed.get("calls") is not None else perf.get("drawCalls")
        draw_calls = perf.get("drawCalls")
        fps = perf.get("fps")
        software = bool(parsed.get("software"))
        results[level] = {
            "calls": calls,
            "drawCalls": draw_calls,
            "fps": fps,
            "triangles": parsed.get("triangles"),
            "software": software,
        }
        if calls is None or draw_calls is None or int(calls) > 280 or int(draw_calls) > 280:
            ok = False
        if require_hardware and (software or int(fps or 0) < 55):
            ok = False

    page.keyboard.press("p")
    report.record("panel_p_draw_calls_le_280", ok, json.dumps(results, ensure_ascii=False))


def verify_reduced_motion_and_amber(page: Page, report: RunReport) -> None:
    amber_info = page.evaluate(
        """() => {
            const nonAttentionAmber = [];
            for (const btn of document.querySelectorAll('.spike-cast button')) {
                if (btn.getAttribute('data-pose') === 'attention') continue;
                const dot = btn.querySelector('span');
                if (!dot) continue;
                if (getComputedStyle(dot).backgroundColor === 'rgb(255, 176, 0)') {
                    nonAttentionAmber.push(btn.getAttribute('data-puesto') || btn.textContent);
                }
            }
            return { nonAttentionAmber };
        }"""
    )
    amber_ok = len(amber_info["nonAttentionAmber"]) == 0
    report.record("amber_rule_exclusive", amber_ok, f"non_attention_amber={amber_info['nonAttentionAmber']}")

    page.emulate_media(reduced_motion="reduce")
    page.wait_for_selector(".spike[data-reduced-motion='true']", timeout=10000)
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    canvas = page.locator(".spike-canvas canvas").first
    _, _, raw1 = decode_png_idat(canvas.screenshot(type="png"))
    page.wait_for_timeout(600)
    _, _, raw2 = decode_png_idat(canvas.screenshot(type="png"))
    diff = byte_diff_ratio(raw1, raw2)
    page.emulate_media(reduced_motion="no-preference")
    page.wait_for_selector(".spike[data-reduced-motion='false']", timeout=10000)
    report.record("prefers_reduced_motion", diff <= 0.002, f"canvas_diff_600ms={diff:.5f}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Paso 4C opaque-box Playwright WebGL E2E suite")
    parser.add_argument("--url", default="http://127.0.0.1:8797", help="Running harness base URL")
    parser.add_argument("--verify-only", action="store_true", help="Run verification without writing captures")
    parser.add_argument("--capture-dir", type=Path, default=None, help="Optional directory to save verification PNGs")
    parser.add_argument("--vulkan", action="store_true", help="Launch Chromium with hardware Vulkan ANGLE flags")
    parser.add_argument("--require-hardware", action="store_true", help="Fail if WebGL runs on software renderer or <55 FPS")
    args = parser.parse_args()

    if args.capture_dir:
        args.capture_dir.mkdir(parents=True, exist_ok=True)

    report = RunReport(url=args.url)
    launch_args = VULKAN_ARGS if args.vulkan else SWIFTSHADER_ARGS

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=launch_args)
        context = browser.new_context(viewport=VIEWPORT, reduced_motion="no-preference")
        page = context.new_page()
        attach_error_listeners(page, report)
        try:
            verify_2d_default(page, args.url, report)
            verify_switcher_and_layout(page, report)
            verify_direct_query_entry(page, args.url, report)
            verify_live_and_sim_local(page, args.url, report)
            verify_panel_p_draw_calls(page, args.require_hardware, report)
            verify_reduced_motion_and_amber(page, report)
        finally:
            context.close()
            browser.close()

    if report.console_errors:
        print(f"[FAIL] console_errors: {report.console_errors}")
    if report.page_errors:
        print(f"[FAIL] page_errors: {report.page_errors}")
    if report.http_errors:
        print(f"[FAIL] http_errors: {report.http_errors}")

    print(
        json.dumps(
            {
                "ok": report.ok,
                "checks_passed": sum(1 for c in report.checks if c["passed"]),
                "checks_total": len(report.checks),
                "console_errors": len(report.console_errors),
                "page_errors": len(report.page_errors),
                "http_errors": len(report.http_errors),
            },
            ensure_ascii=False,
        )
    )
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
