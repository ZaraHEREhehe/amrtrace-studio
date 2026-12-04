"""The replay stack leaves the assistant's model off by default, and lets deploy/replay/.env turn it on."""

import pathlib
import re

COMPOSE = pathlib.Path(__file__).resolve().parents[2] / "deploy" / "replay" / "compose.yml"
NAMES = ("AMRTRACE_COPILOT_LOCAL_MODEL", "AMRTRACE_COPILOT_LOCAL_URL", "GROQ_API_KEY", "AMRTRACE_COPILOT_HOSTED_MODEL")


def test_the_api_reads_the_model_settings_from_the_env_file_and_defaults_them_to_empty():
    text = COMPOSE.read_text(encoding="utf-8")
    for name in NAMES:
        assert re.search(rf"^\s+{name}: \$\{{{name}:-\}}\s*$", text, re.MULTILINE), name


def test_no_key_value_is_written_into_the_compose_file():
    text = COMPOSE.read_text(encoding="utf-8")
    assert not re.search(r"gsk_[A-Za-z0-9]{10,}", text)
