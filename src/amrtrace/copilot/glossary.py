"""The plain meaning of the workbench's own words, for questions such as "what is an isolate?".

These definitions are written here, not by a model and not read from the ledger. The assistant shows each one as a
glossary source, so the page can tell the reader it is a fixed definition and not a stored record about a case.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class Entry:
    key: str
    names: tuple[str, ...]      # the words that ask for it, singular and plural, lower case
    text: str


ENTRIES = (
    Entry("isolate", ("isolate", "isolates"),
          "An isolate is one bacterial sample whose genome and lab drug tests are stored in the source data. It is named "
          "by its accession, and it can have several cases, one for each antibiotic."),
    Entry("case", ("case", "cases"),
          "A case is one isolate paired with one antibiotic. The workbench works out a state for each case from the lab "
          "result and the genes found in that isolate."),
    Entry("case state", ("state", "states", "case state", "case states"),
          "A case state is the conclusion the workbench reached for a case in one release. Concordant means the lab "
          "result and the genes found agree, discordant means they disagree, and unresolved means the evidence could "
          "not settle it, for example because the result is missing or censored."),
    Entry("release", ("release", "releases"),
          "A release is a published, fixed set of case states, worked out under one set of source, rule and tool "
          "versions. R1 is the baseline release."),
    Entry("change", ("change", "changes", "change event", "change events"),
          "A change is a recorded difference in something a case depends on, such as a new edition of an "
          "interpretation table. It names what moved, for example from one version to another, and who registered it."),
    Entry("draft", ("draft", "drafts", "change draft", "change drafts"),
          "A change draft is a change that the detector proposed and nobody has applied yet. Only a person approves "
          "or dismisses it."),
    Entry("dependency", ("dependency", "dependencies"),
          "A dependency is a record of what a case's state was built from, such as a lab result, a genotype row, an "
          "interpretation rule or a version. When one of them changes, the cases that depend on it are checked again."),
    Entry("interpretation rule", ("interpretation rule", "interpretation rules", "rule", "rules"),
          "An interpretation rule turns a measurement, such as an MIC, into a susceptible, intermediate or resistant "
          "label for one organism and one antibiotic, using a standard such as CLSI."),
    Entry("gene", ("gene", "genes"),
          "A gene is a stretch of an organism's DNA that carries the instructions for a protein or RNA. The genes "
          "found in an isolate's genome are stored here as genotype rows, and the ones linked to resistance are "
          "called determinants."),
    Entry("genotype", ("genotype", "genotypes"),
          "The genotype of an isolate is the set of genes and mutations found in its genome. The workbench stores "
          "them as genotype rows and uses the ones linked to resistance as evidence for a case."),
    Entry("phenotype", ("phenotype", "phenotypes"),
          "The phenotype is what the lab test showed: whether the isolate was susceptible, intermediate or resistant "
          "to an antibiotic. It is stored with each AST result."),
    Entry("antibiotic", ("antibiotic", "antibiotics", "drug", "drugs"),
          "An antibiotic here is a drug that an isolate was tested against in the lab. Each case pairs one isolate "
          "with one antibiotic."),
    Entry("panel", ("panel", "panels"),
          "A panel is the versioned list of antibiotics that cases are evaluated for. Its version is one of the "
          "versions a release is worked out under."),
    Entry("determinant", ("determinant", "determinants"),
          "A determinant is a gene or mutation found in an isolate's genome that can be linked to resistance to an "
          "antibiotic."),
    Entry("AST", ("ast", "ast result", "ast results"),
          "AST is antimicrobial susceptibility testing, the lab test that shows how an isolate responds to an "
          "antibiotic."),
    Entry("MIC", ("mic", "mics"),
          "MIC is the minimum inhibitory concentration: the lowest concentration of an antibiotic that stops the "
          "isolate from growing."),
    Entry("version vector", ("version vector", "version vectors"),
          "A version vector is the set of versions a release was worked out under: the source data, tools, "
          "reference databases, mappings, rules and panels."),
)

# words that only frame a request for a meaning, so what is left must be the term itself
_FRAME = frozenset({"what", "whats", "is", "are", "an", "a", "does", "do", "mean", "means", "meaning",
                    "of", "define", "definition", "explain", "tell", "me", "about", "in", "amrtrace", "here",
                    "term", "word"})
_BY_NAME = {name: entry for entry in ENTRIES for name in entry.names}


def definition_for(question: str) -> Optional[Entry]:
    """The entry the question asks about, only when the question is nothing but a request for that word's meaning.

    "what is an isolate?" and "isolates" qualify. "what is the isolate for this case?" does not: it asks about a
    stored record, so it is answered from the case and not from the glossary. "the" is not a framing word for the same
    reason: "what is the state?" asks about the case in view.
    """
    # apostrophes are dropped first, so "what's" is one word and not "what" and "s"
    text = re.sub(r"['\u2019]", "", question.lower())
    words = [w for w in re.sub(r"[^a-z0-9 ]+", " ", text).split() if w not in _FRAME]
    return _BY_NAME.get(" ".join(words)) if words else None
