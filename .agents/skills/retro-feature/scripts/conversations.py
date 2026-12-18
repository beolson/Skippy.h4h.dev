#!/usr/bin/env python3
"""
What happened in the conversations on one git branch, from Claude Code's transcripts: the skills
run, each message the user wrote with what Claude had just said, answers to questions, interruptions,
refused tool calls, and code-review findings. Reads only.

Usage: conversations.py [branch]   (default: the current branch)

Transcripts are in ~/.claude/projects/<folder>/*.jsonl, where <folder> is the working directory
with every "/" and "." made "-". Every line records the branch it ran on, so one session that
spans several branches is split correctly. Folders of worktrees inside the repository are read too.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

CONTEXT = 400  # characters of Claude's last words before each user message
MESSAGE = 1500  # characters of each user message

root = subprocess.run(
    ["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, check=True
).stdout.strip()
branch = (
    sys.argv[1]
    if len(sys.argv) > 1
    else subprocess.run(
        ["git", "branch", "--show-current"], capture_output=True, text=True, check=True
    ).stdout.strip()
)
projects = Path.home() / ".claude" / "projects"
slug = re.sub(r"[/.]", "-", root)
folders = [p for p in projects.glob(slug + "*") if p.is_dir()] if projects.exists() else []

NOISE = (
    "<local-command-caveat>",
    "<local-command-stdout>",
    "<system-reminder>",
    "Base directory for this skill:",
    "This session is being continued",
    "<bash-input>",
    "<bash-stdout>",
    "<bash-stderr>",
    "<task-notification>",
)


def clip(text, n):
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= n else text[: n - 1] + "…"


def texts(content):
    if isinstance(content, str):
        return [content]
    return [part.get("text", "") for part in content if part.get("type") == "text"]


def result_text(part):
    content = part.get("content")
    if isinstance(content, list):
        return " ".join(c.get("text", "") for c in content if isinstance(c, dict))
    return str(content or "")


def events(path):
    """This branch's events in one transcript, in order."""
    last_said = ""
    pending_questions = {}
    for line in path.open(encoding="utf-8", errors="replace"):
        try:
            entry = json.loads(line)
        except json.JSONDecodeError:
            continue
        if entry.get("gitBranch") != branch or entry.get("isSidechain"):
            continue
        at = (entry.get("timestamp") or "")[:16].replace("T", " ")
        message = entry.get("message") or {}
        content = message.get("content", "")
        if entry.get("type") == "assistant" and isinstance(content, list):
            for part in content:
                if part.get("type") == "text" and part.get("text", "").strip():
                    last_said = part["text"]
                elif part.get("type") == "tool_use":
                    name, given = part.get("name", ""), part.get("input") or {}
                    if name == "AskUserQuestion":
                        pending_questions[part.get("id")] = [
                            q.get("question", "") for q in given.get("questions", [])
                        ]
                    elif name == "ReportFindings":
                        for finding in given.get("findings", []):
                            yield at, "review finding", clip(
                                finding.get("short_summary") or finding.get("summary", ""), 300
                            ), ""
                    elif name == "Skill":
                        yield at, "skill", given.get("skill", ""), ""
        elif entry.get("type") == "user":
            if entry.get("isMeta"):
                continue
            if isinstance(content, list):
                for part in content:
                    if part.get("type") != "tool_result":
                        continue
                    text = result_text(part)
                    if part.get("tool_use_id") in pending_questions:
                        asked = " / ".join(pending_questions.pop(part["tool_use_id"]))
                        yield at, "answer", clip(text, MESSAGE), clip(asked, CONTEXT)
                    elif part.get("is_error") and re.search(
                        r"user (doesn't want|rejected|denied)|declined|not allowed", text, re.I
                    ):
                        yield at, "refused", clip(text, 300), clip(last_said, CONTEXT)
            for text in texts(content):
                if not text.strip() or text.lstrip().startswith(NOISE):
                    continue
                command = re.search(r"<command-name>/?([^<]+)</command-name>", text)
                if command:
                    args = re.search(r"<command-args>([^<]*)</command-args>", text)
                    yield at, "command", (
                        command.group(1) + (" " + args.group(1) if args and args.group(1) else "")
                    ), ""
                elif text.startswith("[Request interrupted"):
                    yield at, "interrupted", "", clip(last_said, CONTEXT)
                else:
                    yield at, "user", clip(text, MESSAGE), clip(last_said, CONTEXT)


sessions = []
for folder in folders:
    for path in folder.glob("*.jsonl"):
        found = list(events(path))
        if found:
            sessions.append((found[0][0], path, found))

print(f"branch: {branch}")
print(f"transcripts read: {', '.join(str(f) for f in folders) or 'none found under ' + str(projects)}")
print(f"sessions on this branch: {len(sessions)}")
for start, path, found in sorted(sessions):
    print(f"\n## session {path.stem}, from {start}")
    for at, kind, text, context in found:
        if context:
            print(f"\n[{at}] Claude had said: {context}")
        print(f"[{at}] {kind}: {text}" if text else f"[{at}] {kind}")
