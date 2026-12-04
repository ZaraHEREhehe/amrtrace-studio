"""The glossary answers a question that only asks what a workbench word means, and nothing else."""

import pytest

from amrtrace.copilot.glossary import ENTRIES, definition_for


@pytest.mark.parametrize("question", ["isolates", "what is an isolate?", "What is an isolate", "define isolate",
                                      "what does isolate mean", "explain isolates", "what's an isolate?",
                                      "what\u2019s an isolate?", "whats an isolate"])
def test_a_request_for_a_meaning_finds_its_entry(question):
    assert definition_for(question).key == "isolate"


@pytest.mark.parametrize("question", [
    "what is the isolate for this case?",     # asks about a stored record
    "what is the state?",                      # "the" points at the case in view
    "what is this case?",
    "why did this case change?",
    "what is blaCTX-M-15?",                    # a gene symbol is looked up in the genotype rows
    "tell me something interesting",
    "",
])
def test_a_question_about_a_record_or_a_gene_is_not_a_definition(question):
    assert definition_for(question) is None


def test_every_entry_is_found_by_each_of_its_names_and_is_plain_text():
    for entry in ENTRIES:
        for name in entry.names:
            assert definition_for(f"what is {name}?") is entry
        assert entry.text.endswith(".") and "\n" not in entry.text


def test_no_two_entries_share_a_name():
    names = [name for entry in ENTRIES for name in entry.names]
    assert len(names) == len(set(names))


@pytest.mark.parametrize("question,key", [("what is a gene?", "gene"), ("what are genotypes", "genotype"),
                                          ("what is a phenotype", "phenotype"), ("what is a panel?", "panel"),
                                          ("what is an antibiotic", "antibiotic")])
def test_the_biology_words_are_defined_too(question, key):
    assert definition_for(question).key == key
