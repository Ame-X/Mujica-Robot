from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m mujica_runtime.cli")
    parser.add_argument("operation", choices=["validate", "simulate", "evaluate-case", "train", "calibrate", "hardware-capture", "render-replay", "render-design-preview", "analyze-design", "audit-twin", "describe-state", "search-reflex", "live-session"])
    parser.add_argument("--request", required=True)
    args = parser.parse_args()
    request = json.loads(Path(args.request).read_text())
    if args.operation == "live-session":
        from .live_session import run_live_session
        run_live_session(request)
        return
    if args.operation in ("validate", "simulate", "evaluate-case"):
        from .simulation import simulate, validate_model
        if args.operation == "validate":
            result = validate_model(request)
        elif args.operation == "simulate":
            result = simulate(request, persist=True)
        else:
            result = simulate(request, persist=False)
    elif args.operation == "train":
        from .training import train
        result = train(request)
    elif args.operation == "calibrate":
        from .calibration import calibrate
        result = calibrate(request)
    elif args.operation == "hardware-capture":
        from .hardware_capture import capture_hardware
        result = capture_hardware(request)
    elif args.operation == "render-replay":
        from .replay import render_replay
        result = render_replay(request)
    elif args.operation == "render-design-preview":
        from .design_preview import render_design_preview
        result = render_design_preview(request)
    elif args.operation == "analyze-design":
        from .design_analysis import analyze_design
        result = analyze_design(request)
    elif args.operation == "audit-twin":
        from .twin_audit import audit_twin
        result = audit_twin(request)
    elif args.operation == "search-reflex":
        from .reflex_search import search_reflex
        result = search_reflex(request)
    else:
        from .state_abi import describe_state
        result = describe_state(request)
    sys.stdout.write(json.dumps(result, separators=(",", ":"), ensure_ascii=False))


if __name__ == "__main__":
    main()
