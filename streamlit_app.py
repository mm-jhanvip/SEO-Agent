"""Root-level Streamlit entry point that works independently of the shell cwd."""

from __future__ import annotations

import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent
project_root_text = str(PROJECT_ROOT)
if project_root_text not in sys.path:
    sys.path.insert(0, project_root_text)


def run() -> None:
    from app.ui import main

    main()


run()
