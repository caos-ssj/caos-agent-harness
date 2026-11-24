"""Opaque-box Playwright WebGL E2E verification and capture script for Paso 2D (?prueba3d=1).

Run via system Python with Playwright installed:
    python3 tests/e2e_paso2d.py --url http://127.0.0.1:8791 --verify-only
    python3 tests/e2e_paso2d.py --url http://127.0.0.1:8791 --capture-dir tmp/paso2d-capturas
"""
from __future__ import annotations

import argparse
import json
import os
import re
import struct
import sys
import urllib.parse
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from playwright.sync_api import ConsoleMessage, Page, Response, sync_playwright

CHROMIUM_WEBGL_ARGS = [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-webgl",
    "--ignore-gpu-blocklist",
]

VIEWPORT = {"width": 1440, "height": 900}

VISTAS: tuple[tuple[str, str], ...] = (
    ("noche", "paso2d-noche.png"),
    ("dia", "paso2d-dia.png"),
    ("rotulo", "paso2d-rotulo.png"),
    ("tuberia", "paso2d-tuberia.png"),
    ("mutacion", "paso2d-mutacion.png"),
    ("interaccion", "paso2d-interaccion.png"),
)

REQUIRED_FONTS = (
    ("UnifrakturMaguntia", "36px 'UnifrakturMaguntia'"),
    ("EB Garamond", "16px 'EB Garamond'"),
    ("JetBrains Mono", "14px 'JetBrains Mono'"),
)

SIM_LABEL_RE = re.compile(r"SIMULAD[OA]|SIMULACI[ÓO]N", re.IGNORECASE)


@dataclass
class RunReport:
    url: str
    checks: list[dict[str, Any]] = field(default_factory=list)
    console_errors: list[str] = field(default_factory=list)
    page_errors: list[str] = field(default_factory=list)
    http_errors: list[str] = field(default_factory=list)
    captures: list[str] = field(default_factory=list)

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
    """Decode PNG dimensions and decompressed IDAT scanlines using stdlib only."""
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
    """Count distinct 4-byte pixel slices across decompressed scanlines."""
    if len(raw_idat) < 16:
        return 0
    stride = max(4, (len(raw_idat) // sample_count) & ~3)
    samples = {
        raw_idat[i : i + 4]
        for i in range(1, len(raw_idat) - 4, stride)
    }
    return len(samples)


def byte_diff_ratio(raw_a: bytes, raw_b: bytes) -> float:
    """Return fraction of differing bytes between two equal-sized IDAT buffers."""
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


def verify_api_lab(page: Page, base_url: str, report: RunReport) -> dict[str, Any]:
    lab_url = urllib.parse.urljoin(base_url.rstrip("/") + "/", "api/office/lab")
    state_url = urllib.parse.urljoin(base_url.rstrip("/") + "/", "api/state")
    ofl_url = urllib.parse.urljoin(base_url.rstrip("/") + "/", "fonts/LICENSE-OFL.txt")

    lab_resp = page.request.get(lab_url)
    if lab_resp.status != 200:
        report.record("api_office_lab", False, f"HTTP {lab_resp.status} from /api/office/lab")
        return {}
    lab = lab_resp.json()
    mut = lab.get("mutation") or {}
    tests_info = lab.get("tests") or {}
    items = mut.get("items") or []
    caught = mut.get("caught")
    total = mut.get("total")
    pytest_count = tests_info.get("pytest_count")

    lab_ok = (
        caught == 26
        and total == 26
        and len(items) == 26
        and all(item.get("status") == "detectada" for item in items)
        and isinstance(pytest_count, int)
        and pytest_count >= 491
    )
    report.record(
        "api_office_lab",
        lab_ok,
        f"mutation={caught}/{total}, items={len(items)}, pytest_count={pytest_count}",
    )

    state_resp = page.request.get(state_url)
    state_ok = False
    if state_resp.status == 200:
        q_mut = (state_resp.json().get("quality") or {}).get("mutation")
        state_ok = q_mut == {"caught": 26, "total": 26, "source": "make mutation"}
    report.record("api_state_mutation_surface", state_ok, f"HTTP {state_resp.status}, quality.mutation preserved={state_ok}")

    ofl_resp = page.request.get(ofl_url)
    ofl_text = ofl_resp.text() if ofl_resp.status == 200 else ""
    ofl_ok = (
        ofl_resp.status == 200
        and "UnifrakturMaguntia" in ofl_text
        and "SIL OPEN FONT LICENSE" in ofl_text
    )
    report.record("fonts_ofl_license", ofl_ok, f"HTTP {ofl_resp.status}, UnifrakturMaguntia OFL 1.1 present={ofl_ok}")
    return lab


def verify_webgl_canvas(page: Page, report: RunReport) -> None:
    canvas = page.locator(".spike-canvas canvas").first
    box = canvas.bounding_box()
    dims = page.evaluate(
        """() => {
            const c = document.querySelector('.spike-canvas canvas');
            if (!c) return null;
            let glOk = false;
            try {
                const probe = document.createElement('canvas');
                glOk = Boolean(probe.getContext('webgl2') || probe.getContext('webgl'));
            } catch {
                glOk = false;
            }
            return { width: c.width, height: c.height, glOk };
        }"""
    )
    canvas_png = canvas.screenshot(type="png")
    png_w, png_h, raw_idat = decode_png_idat(canvas_png)
    unique_samples = count_unique_pixel_samples(raw_idat)

    ok = (
        box is not None
        and box["width"] > 200
        and box["height"] > 200
        and dims is not None
        and dims["glOk"] is True
        and dims["width"] > 0
        and dims["height"] > 0
        and unique_samples > 12
    )
    report.record(
        "webgl_canvas_active",
        ok,
        f"bbox={box}, buffer={dims}, png={png_w}x{png_h}, unique_samples={unique_samples}",
    )


def verify_fonts_and_styles(page: Page, report: RunReport) -> None:
    font_results = page.evaluate(
        """async (specs) => {
            await document.fonts.ready;
            const loaded = {};
            for (const [family, desc] of specs) {
                try {
                    await document.fonts.load(desc);
                } catch {}
                const matching = Array.from(document.fonts).filter(
                    f => f.family.replace(/['"]/g, '') === family && f.status === 'loaded'
                );
                loaded[family] = {
                    check: document.fonts.check(desc),
                    loadedFaces: matching.length,
                };
            }
            const spike = document.querySelector('.spike');
            const header = document.querySelector('.spike-header');
            const telemetry = document.querySelector('[data-testid="lab-telemetry"]') || document.querySelector('.spike-meta');
            const bodyFont = spike ? getComputedStyle(spike).fontFamily : '';
            const headerFont = header ? getComputedStyle(header).fontFamily : '';
            const telemetryFont = telemetry ? getComputedStyle(telemetry).fontFamily : '';
            const spikeBg = spike ? getComputedStyle(spike).backgroundColor : '';
            return { loaded, bodyFont, headerFont, telemetryFont, spikeBg };
        }""",
        [[fam, desc] for fam, desc in REQUIRED_FONTS],
    )

    loaded_map = font_results["loaded"]
    all_fonts_ok = all(
        loaded_map[fam]["check"] or loaded_map[fam]["loadedFaces"] > 0
        for fam, _ in REQUIRED_FONTS
    )
    report.record("fonts_loaded", all_fonts_ok, json.dumps(loaded_map, ensure_ascii=False))

    body_font = font_results["bodyFont"]
    telemetry_font = font_results["telemetryFont"]
    forbidden = ("system-ui", "ibm plex sans")
    style_ok = (
        "eb garamond" in body_font.lower()
        and not any(bad in body_font.lower() for bad in forbidden)
        and "jetbrains mono" in telemetry_font.lower()
    )
    report.record(
        "hud_typography",
        style_ok,
        f"spike='{body_font}', telemetry='{telemetry_font}'",
    )

    bg = font_results["spikeBg"]
    nums = [int(n) for n in re.findall(r"\d+", bg)]
    dark_ok = len(nums) >= 3 and max(nums[:3]) <= 24
    report.record("caos_dark_ground", dark_ok, f"computed .spike background={bg}")


def verify_hud_mutation_readout(page: Page, lab_data: dict[str, Any], report: RunReport) -> None:
    expected_count = str((lab_data.get("tests") or {}).get("pytest_count", 491))
    spike_text = page.locator(".spike").inner_text()
    has_ratio = "26/26" in spike_text
    has_tests = expected_count in spike_text
    report.record(
        "hud_mutation_readout",
        has_ratio and has_tests,
        f"26/26={has_ratio}, pytest_count({expected_count})={has_tests}",
    )


def verify_live_and_amber_rule(page: Page, report: RunReport) -> None:
    info = page.evaluate(
        """() => {
            const spike = document.querySelector('.spike');
            const simMode = spike?.getAttribute('data-sim-mode');
            const nonAttentionAmber = [];
            for (const btn of document.querySelectorAll('.spike-cast button')) {
                if (btn.getAttribute('data-pose') === 'attention') continue;
                const dot = btn.querySelector('span');
                if (!dot) continue;
                const bg = getComputedStyle(dot).backgroundColor;
                if (bg === 'rgb(255, 176, 0)') {
                    nonAttentionAmber.push(btn.getAttribute('data-puesto') || btn.textContent);
                }
            }
            return { simMode, nonAttentionAmber };
        }"""
    )
    live_ok = info["simMode"] == "false"
    amber_ok = len(info["nonAttentionAmber"]) == 0
    report.record("live_mode_default", live_ok, f"data-sim-mode={info['simMode']}")
    report.record(
        "amber_rule_non_attention",
        amber_ok,
        f"non-attention elements with #ffb000={info['nonAttentionAmber']}",
    )


def verify_reduced_motion(page: Page, report: RunReport) -> None:
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_selector(".spike[data-reduced-motion='true']", timeout=10000)
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")

    diag = page.evaluate(
        """() => {
            const spike = document.querySelector('.spike');
            const attr = spike?.getAttribute('data-reduced-motion');
            const runningCssAnims = [];
            for (const el of document.querySelectorAll('.spike, .spike *')) {
                const st = getComputedStyle(el);
                if (
                    st.animationName &&
                    st.animationName !== 'none' &&
                    st.animationPlayState === 'running' &&
                    st.animationIterationCount === 'infinite'
                ) {
                    runningCssAnims.push(`${el.tagName}.${el.className}:${st.animationName}`);
                }
            }
            return { attr, runningCssAnims };
        }"""
    )

    canvas = page.locator(".spike-canvas canvas").first
    _, _, raw1 = decode_png_idat(canvas.screenshot(type="png"))
    page.wait_for_timeout(600)
    _, _, raw2 = decode_png_idat(canvas.screenshot(type="png"))
    diff = byte_diff_ratio(raw1, raw2)

    reduced_ok = diag["attr"] == "true" and not diag["runningCssAnims"] and diff <= 0.002
    report.record(
        "prefers_reduced_motion_reduce",
        reduced_ok,
        f"data-reduced-motion={diag['attr']}, running_css_anims={diag['runningCssAnims']}, canvas_diff_600ms={diff:.5f}",
    )

    page.emulate_media(reduced_motion="no-preference")
    page.wait_for_selector(".spike[data-reduced-motion='false']", timeout=10000)
    restored = page.locator(".spike").get_attribute("data-reduced-motion")
    report.record(
        "prefers_reduced_motion_restore",
        restored == "false",
        f"data-reduced-motion={restored}",
    )


def verify_simulation_badge(page: Page, expected_vista: str, report: RunReport) -> None:
    state = page.evaluate(
        """() => {
            const spike = document.querySelector('.spike');
            if (!spike) return null;
            const simMode = spike.getAttribute('data-sim-mode');
            const vista = spike.getAttribute('data-vista-active');
            const badge = document.querySelector('[data-testid="sim-badge"]') || document.querySelector('.spike-sim-badge');
            let badgeVisible = false;
            let badgeText = '';
            if (badge) {
                const st = getComputedStyle(badge);
                const rect = badge.getBoundingClientRect();
                badgeText = (badge.textContent || '').trim();
                badgeVisible = st.display !== 'none' && st.visibility !== 'hidden' && parseFloat(st.opacity) > 0 && rect.width > 0 && rect.height > 0;
            }
            return { simMode, vista, badgeVisible, badgeText, fullText: spike.innerText };
        }"""
    )
    ok = (
        state is not None
        and state["simMode"] == "true"
        and state["vista"] == expected_vista
        and state["badgeVisible"]
        and bool(SIM_LABEL_RE.search(state["badgeText"] or state["fullText"]))
    )
    report.record(
        f"sim_label_{expected_vista}",
        ok,
        f"simMode={state and state['simMode']}, vista={state and state['vista']}, badge='{state and state['badgeText']}'",
    )


def activate_vista(page: Page, base_url: str, vista: str) -> None:
    btn = page.locator(f"button[data-vista='{vista}']")
    if btn.count() > 0:
        btn.first.click()
        page.wait_for_selector(f".spike[data-vista-active='{vista}']", timeout=10000)
    else:
        sim_url = build_url(base_url, prueba3d="1", sim="1", vista=vista)
        page.goto(sim_url, wait_until="domcontentloaded")
        wait_for_scene_ready(page)
    page.wait_for_function(
        """(v) => {
            const b = document.querySelector(`button[data-vista="${v}"]`);
            if (!b) return false;
            return b.getAttribute('aria-pressed') === 'true' && getComputedStyle(b).borderColor === 'rgb(235, 211, 187)';
        }""",
        arg=vista,
        timeout=10000,
    )
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    # Allow camera flight (~0.72s) + pipeline/interaction motion to enter frame cleanly.
    page.wait_for_timeout(1200)
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")


def run_suite(base_url: str, capture_dir: Path | None) -> RunReport:
    report = RunReport(url=base_url)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=CHROMIUM_WEBGL_ARGS)
        context = browser.new_context(viewport=VIEWPORT, reduced_motion="no-preference")
        page = context.new_page()
        attach_error_listeners(page, report)

        try:
            # 1. Live mode verification (?prueba3d=1)
            live_url = build_url(base_url, prueba3d="1")
            page.goto(live_url, wait_until="domcontentloaded")
            wait_for_scene_ready(page)

            lab_data = verify_api_lab(page, base_url, report)
            verify_webgl_canvas(page, report)
            verify_fonts_and_styles(page, report)
            verify_hud_mutation_readout(page, lab_data, report)
            verify_live_and_amber_rule(page, report)
            verify_reduced_motion(page, report)

            # 2. Query-param simulated mode entry (?prueba3d=1&sim=1&vista=noche)
            sim_noche_url = build_url(base_url, prueba3d="1", sim="1", vista="noche")
            page.goto(sim_noche_url, wait_until="domcontentloaded")
            wait_for_scene_ready(page)
            page.wait_for_timeout(1200)
            verify_simulation_badge(page, "noche", report)

            # 3. Traverse all 6 required vistas (and save PNG captures if requested)
            vista_samples: dict[str, bytes] = {}
            if capture_dir is not None:
                capture_dir.mkdir(parents=True, exist_ok=True)

            for vista, filename in VISTAS:
                activate_vista(page, base_url, vista)
                verify_simulation_badge(page, vista, report)
                if vista == "mutacion":
                    verify_hud_mutation_readout(page, lab_data, report)
                png_bytes = page.screenshot(type="png", full_page=False)
                w, h, raw_idat = decode_png_idat(png_bytes)
                vista_samples[vista] = raw_idat
                dim_ok = (w, h) == (VIEWPORT["width"], VIEWPORT["height"])
                if not dim_ok:
                    report.record(f"viewport_{vista}", False, f"Expected 1440x900, got {w}x{h}")
                if capture_dir is not None:
                    out_path = capture_dir / filename
                    out_path.write_bytes(png_bytes)
                    report.captures.append(str(out_path))

            # Verify night vs day renders produce clearly distinct frames
            day_night_diff = byte_diff_ratio(vista_samples["noche"], vista_samples["dia"])
            report.record(
                "day_vs_night_visual_delta",
                day_night_diff > 0.05,
                f"noche_vs_dia_diff={day_night_diff:.4f}",
            )

            # Verify no paso2d video artifacts were written when capturing
            if capture_dir is not None:
                videos = [
                    p.name
                    for p in capture_dir.iterdir()
                    if p.name.startswith("paso2d") and p.suffix.lower() in {".mp4", ".webm"}
                ]
                report.record("png_only_no_video", not videos, f"captures={len(report.captures)}, videos={videos}")
        finally:
            context.close()
            browser.close()

    report.record(
        "zero_browser_errors",
        not report.console_errors and not report.page_errors and not report.http_errors,
        f"console_errors={report.console_errors}, page_errors={report.page_errors}, http_errors={report.http_errors}",
    )
    return report


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Opaque-box Playwright WebGL E2E checks & PNG captures for Paso 2D (?prueba3d=1)."
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("PASO2D_URL", "http://127.0.0.1:8791"),
        help="Running caos_harness server base URL (default: http://127.0.0.1:8791).",
    )
    parser.add_argument(
        "--capture-dir",
        default=os.environ.get("PASO2D_CAPTURE_DIR", "tmp/paso2d-capturas"),
        help="Directory to write the 6 paso2d-*.png screenshots (default: tmp/paso2d-capturas).",
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="Run all opaque-box assertions without writing PNG capture files.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    capture_dir = None if args.verify_only else Path(args.capture_dir)
    report = run_suite(args.url, capture_dir)
    if report.captures:
        print(f"Saved {len(report.captures)} PNG captures:")
        for item in report.captures:
            print(f"  - {item}")
    return 0 if report.ok else 1


if __name__ == "__main__":
    sys.exit(main())
