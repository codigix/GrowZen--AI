"""Own and client sites are whitelisted; the disavow file lists real spam only."""
from app.backlinks import curate

DOMS = [
    {"domain": "clientshop.in", "group": "review", "band": "toxic", "markers": ["sitewide", "weak_domain"], "links": 40},
    {"domain": "casino-win77.xyz", "group": "review", "band": "toxic", "markers": ["spam_tld", "spam_words", "money_anchor"], "links": 3},
    {"domain": "weaksite.com", "group": "review", "band": "toxic", "markers": ["weak_domain", "irrelevant_theme"], "links": 2},
    {"domain": "listing.example", "group": "review", "band": "toxic", "markers": ["link_directory", "sitewide"], "links": 5},
    {"domain": "decided.xyz", "group": "whitelist", "band": "toxic", "markers": ["spam_tld"], "links": 1},
    {"domain": "okforum.com", "group": "review", "band": "clean", "markers": ["forum_comment"], "links": 1},
    {"domain": "net.example", "group": "review", "band": "toxic", "markers": ["network_ip"], "links": 4},
]
OWN = {"clientshop.in", "codigix.co"}


def test_only_undecided_own_or_client_sites_are_whitelisted():
    assert curate.pick_own(DOMS, OWN) == ["clientshop.in"]


def test_spam_needs_a_spam_marker_of_its_own_and_never_lists_own_or_decided_sites():
    picks = [d["domain"] for d in curate.pick_spam(DOMS, OWN)]
    assert picks == ["casino-win77.xyz", "net.example"]  # weak/irrelevant/directory alone is not spam; decided and clean ones are skipped
    assert "clientshop.in" not in picks


def test_the_file_is_in_googles_format_with_the_reason():
    text = curate.file_text("codigix.co", curate.pick_spam(DOMS, OWN))
    assert text.count("domain:") == 2 and "domain:casino-win77.xyz" in text and "# spam_tld, spam_words (3 links)" in text and text.startswith("# Disavow file prepared")
