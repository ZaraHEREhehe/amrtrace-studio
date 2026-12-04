"""The language-model layer of the Review Copilot (task I-19, D-27).

Templates always come first. A language model may only reword them, sentence by sentence: it gets the template
sentences and must return the same number, in the same order. A reworded sentence keeps the sources of its template,
and it is kept only if it carries exactly the identifiers and numbers of its template; otherwise the template sentence
is used. Any failure (no model configured, no network, a bad answer) leaves the template text, so the copilot always
works offline.

Which models are asked, and in which order, is configured in the environment (.env or the server's runtime.env,
never the repository):
    GROQ_API_KEY                   Groq, the hosted model and the default (AMRTRACE_COPILOT_HOSTED_MODEL picks the model)
    AMRTRACE_COPILOT_HOSTED_URL    where Groq's API is reached; empty means https://api.groq.com. Set it to a relay
                                   (deploy/groq-relay) when the server's region is refused by Groq (HTTP 403)
    AMRTRACE_COPILOT_LOCAL_MODEL   a local model served by Ollama (AMRTRACE_COPILOT_LOCAL_URL, default port 11434)
    AMRTRACE_COPILOT_PROVIDER      which one is asked first: "groq" (the default: Groq, then Ollama if it is set),
                                   "ollama" (Ollama, then Groq if a key is set) or "templates" (no model)
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Protocol

from .templates import CopilotSummary

DEFAULT_LOCAL_URL = "http://127.0.0.1:11434"
HOSTED_BASE_URL = "https://api.groq.com"
CHAT_PATH = "/openai/v1/chat/completions"
HOSTED_URL = HOSTED_BASE_URL + CHAT_PATH
# Groq retires models; AMRTRACE_COPILOT_HOSTED_MODEL overrides this without a code change (GET /openai/v1/models lists them)
DEFAULT_HOSTED_MODEL = "openai/gpt-oss-20b"
TIMEOUT_SECONDS = 20
# a plain name of our own: some hosted APIs (Groq's, behind Cloudflare) answer 403 to Python's default "Python-urllib"
USER_AGENT = "amrtrace-studio-copilot/1.0"

INSTRUCTIONS = (
    "You reword short factual sentences about an antimicrobial-resistance case for a reviewer. Rewrite each sentence "
    "in plain English. Keep every identifier, code, version and number exactly as written. Do not add, remove or "
    "guess any fact. Answer with JSON only: {\"sentences\": [...]} with exactly as many sentences as given, in the "
    "same order."
)

# identifiers and numbers: anything with a digit, and stored codes written in capitals
_TOKEN = re.compile(r"[A-Za-z0-9_.|:<>=+\-]*\d[A-Za-z0-9_.|:<>=+\-]*|\b[A-Z][A-Z0-9_]{2,}\b")


class Rewriter(Protocol):
    name: str

    def rewrite(self, sentences: Sequence[str]) -> list[str]: ...


class RewriteFailed(Exception):
    pass


def facts(text: str) -> set[str]:
    return {token.strip(".,;:()") for token in _TOKEN.findall(text)} - {""}


def keeps_facts(template: str, reworded: str) -> bool:
    """True when the reworded sentence names exactly the identifiers and numbers of its template."""
    return bool(reworded.strip()) and facts(template) == facts(reworded)


def _post_json(url: str, payload: dict, headers: Mapping[str, str] | None = None) -> dict:
    request = urllib.request.Request(
        url, data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "Accept": "application/json", "User-Agent": USER_AGENT,
                 **(headers or {})},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:  # noqa: S310 (fixed URLs)
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # say what the service answered (never the request, which carries the key), so the note explains the fallback
        detail = exc.read(300).decode("utf-8", "replace").strip()
        raise RewriteFailed(f"HTTP {exc.code} from {url}" + (f": {detail}" if detail else "")) from exc


def _sentences_from(content: str, expected: int) -> list[str]:
    try:
        sentences = json.loads(content)["sentences"]
    except (ValueError, KeyError, TypeError) as exc:
        raise RewriteFailed(f"the model did not answer with the expected JSON: {exc}") from exc
    if not isinstance(sentences, list) or len(sentences) != expected or not all(isinstance(s, str) for s in sentences):
        raise RewriteFailed(f"the model returned {len(sentences) if isinstance(sentences, list) else 'no'} sentences, "
                            f"expected {expected}")
    return sentences


def _messages(sentences: Sequence[str]) -> list[dict]:
    return [{"role": "system", "content": INSTRUCTIONS},
            {"role": "user", "content": json.dumps({"sentences": list(sentences)})}]


@dataclass(frozen=True)
class LocalRewriter:
    """A model served on this machine by Ollama: nothing leaves the machine."""

    model: str
    url: str = DEFAULT_LOCAL_URL

    @property
    def name(self) -> str:
        return f"local:{self.model}"

    def chat(self, messages: list[dict]) -> str:
        """One JSON answer to the messages (the chat questions of I-25 use this too)."""
        answer = _post_json(f"{self.url.rstrip('/')}/api/chat",
                            {"model": self.model, "messages": messages, "stream": False, "format": "json"})
        return (answer.get("message") or {}).get("content", "")

    def rewrite(self, sentences: Sequence[str]) -> list[str]:
        return _sentences_from(self.chat(_messages(sentences)), len(sentences))


@dataclass(frozen=True)
class HostedRewriter:
    """The hosted model (Groq's OpenAI-compatible API), asked first by default. The key is read from the environment."""

    api_key: str
    model: str = DEFAULT_HOSTED_MODEL
    url: str = HOSTED_URL

    @property
    def name(self) -> str:
        return f"hosted:{self.model}"

    def chat(self, messages: list[dict]) -> str:
        """One JSON answer to the messages (the chat questions of I-25 use this too)."""
        answer = _post_json(
            self.url,
            {"model": self.model, "messages": messages, "temperature": 0,
             "response_format": {"type": "json_object"}},
            headers={"Authorization": f"Bearer {self.api_key}"},
        )
        try:
            return answer["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise RewriteFailed(f"unexpected answer from {self.url}") from exc

    def rewrite(self, sentences: Sequence[str]) -> list[str]:
        return _sentences_from(self.chat(_messages(sentences)), len(sentences))


PROVIDER_GROQ = "groq"
PROVIDER_OLLAMA = "ollama"
PROVIDER_TEMPLATES = "templates"
DEFAULT_PROVIDER = PROVIDER_GROQ
_PROVIDER_NAMES = {
    "groq": PROVIDER_GROQ, "hosted": PROVIDER_GROQ,
    "ollama": PROVIDER_OLLAMA, "local": PROVIDER_OLLAMA,
    "templates": PROVIDER_TEMPLATES, "none": PROVIDER_TEMPLATES, "off": PROVIDER_TEMPLATES,
}


def hosted_url(base: str | None) -> str:
    """The chat completions URL for a base address: Groq's own when empty; a full URL is kept as it is."""
    base = (base or "").strip().rstrip("/")
    if not base:
        return HOSTED_URL
    if base.endswith("/chat/completions"):
        return base
    return base + CHAT_PATH


def provider_from_env(env: Mapping[str, str] | None = None) -> str:
    """The provider asked first: AMRTRACE_COPILOT_PROVIDER, Groq when it is empty or not a known name."""
    env = os.environ if env is None else env
    return _PROVIDER_NAMES.get((env.get("AMRTRACE_COPILOT_PROVIDER") or "").strip().lower(), DEFAULT_PROVIDER)


def rewriters_from_env(env: Mapping[str, str] | None = None) -> list[Rewriter]:
    """The configured models in the order they are asked: Groq first by default; empty means templates only."""
    env = os.environ if env is None else env
    provider = provider_from_env(env)
    if provider == PROVIDER_TEMPLATES:
        return []
    hosted: list[Rewriter] = []
    local: list[Rewriter] = []
    api_key = (env.get("GROQ_API_KEY") or "").strip()
    if api_key:
        hosted.append(HostedRewriter(api_key, (env.get("AMRTRACE_COPILOT_HOSTED_MODEL") or "").strip()
                                     or DEFAULT_HOSTED_MODEL, hosted_url(env.get("AMRTRACE_COPILOT_HOSTED_URL"))))
    if (env.get("AMRTRACE_COPILOT_LOCAL_MODEL") or "").strip():
        local.append(LocalRewriter(env["AMRTRACE_COPILOT_LOCAL_MODEL"].strip(),
                                   (env.get("AMRTRACE_COPILOT_LOCAL_URL") or "").strip() or DEFAULT_LOCAL_URL))
    return local + hosted if provider == PROVIDER_OLLAMA else hosted + local


def reword(summary: CopilotSummary, rewriters: Sequence[Rewriter]) -> CopilotSummary:
    """The summary reworded by the first model that answers; any sentence that loses or adds a fact stays a template."""
    templates = [s.template_text for s in summary.sentences]
    notes = list(summary.notes)
    for rewriter in rewriters:
        try:
            answers = rewriter.rewrite(templates)
            if len(answers) != len(templates):
                raise RewriteFailed(f"{len(answers)} sentences for {len(templates)}")
        except Exception as exc:  # any failure of an optional layer falls back to the next one, then to templates
            notes.append(f"{rewriter.name} was not used: {type(exc).__name__}: {exc}")
            continue
        sentences = []
        kept = 0
        for sentence, answer in zip(summary.sentences, answers):
            if keeps_facts(sentence.template_text, answer):
                sentences.append(replace(sentence, text=answer.strip()))
                kept += 1
            else:
                sentences.append(sentence)
        notes.append(f"{rewriter.name} reworded {kept} of {len(templates)} sentences; the rest are templates")
        return replace(summary, sentences=tuple(sentences), generator=rewriter.name, notes=tuple(notes))
    return replace(summary, notes=tuple(notes))
