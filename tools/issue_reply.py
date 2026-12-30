#!/usr/bin/env python3
"""The first answer to a new issue (.github/workflows/issue-reply.yml), by the form it came from.

  python3 tools/issue_reply.py bug,plugin    writes the answer to the standard output

A form puts its label on the issue, and only maintainers can add one by hand. So an issue without any of these labels
skipped the forms (the API or a command line can do that), and the answer lists them. No text of the issue is read:
nothing that a person writes in it changes what the bot says or does.

Stdlib only."""
import sys

REPO = "https://github.com/luizgustavosaraiva/pockon"
FORMS = {
    "bug": ("bug_report.yml", "Bug report",
            "A maintainer will try to reproduce it. A photo of the screen and the version of the gadget help the most."),
    "translation": ("language.yml", "New language",
                    "Please wait for a maintainer's answer before you start, so that no work is lost. How the texts work: "
                    f"[Languages]({REPO}/blob/main/docs/languages.md)."),
    "enhancement": ("feature_request.yml", "Improvement",
                    "A maintainer will say whether it fits the core or a plugin. Please wait for that before you write code."),
    "board": ("board_request.yml", "Board request",
              f"What a board needs: [Adding a board]({REPO}/blob/main/docs/adding-a-board.md)."),
    "plugin": ("plugin_proposal.yml", "Plugin proposal",
               f"How to build one: [Creating a plugin]({REPO}/blob/main/docs/creating-a-plugin.md)."),
}
BOT = "<sub>Automatic answer. A person reads every issue.</sub>"


def reply(labels):
    found = [text for label, (_, _, text) in FORMS.items() if label in labels]
    if found:
        return "\n\n".join(["Thank you for writing!", *found, BOT])
    forms = "\n".join(f"- [{name}]({REPO}/issues/new?template={file})" for file, name, _ in FORMS.values())
    return "\n\n".join([
        "Thank you for writing! This issue came without one of our forms, which ask for what we need to help you.",
        "Please look at the one that fits and add here what is missing. There is no need to open another issue.",
        forms, BOT])


if __name__ == "__main__":
    print(reply({x.strip() for x in " ".join(sys.argv[1:]).split(",")}))
