from app.services import content_audit as ca

PAGE = '''export const metadata = {
  title: "Digital Marketing Agency in Pune for Small Business",
  description: "We help small businesses grow online with SEO and ads.",
};
export default function P() {
  return (
    <main>
      <h1>We build websites that bring customers</h1>
      <p>Your data is handled under the Digital Personal Data Protection Act, 2023 and our privacy rules.</p>
      <p>Our team designs, develops and markets your brand.</p>
    </main>
  );
}
'''


def test_prose_skips_meta_and_legal_but_keeps_heading():
    p = ca.prose(PAGE)
    assert any("websites that bring customers" in s for s in p)
    assert not any("Digital Marketing Agency" in s for s in p)
    assert not any("Protection Act" in s for s in p)


def test_refuses_title_line_edit():
    why = ca.valid_edit(PAGE, "Digital Marketing Agency in Pune for Small Business", "Marketing Agency for Small Business", "")
    assert why and "page plans" in why


def test_refuses_legal_edit():
    why = ca.valid_edit(PAGE, "Your data is handled under the Digital Personal Data Protection Act, 2023 and our privacy rules.", "We protect your data well.", "")
    assert why and "legal" in why


def test_refuses_place_only_edit():
    why = ca.valid_edit(PAGE, "Our team designs, develops and markets your brand.", "Our team designs, develops and markets your brand in Pune.", "")
    assert why and "place" in why


def test_allows_real_rewrite_and_no_change():
    assert ca.valid_edit(PAGE, "We build websites that bring customers", "We build websites that win you customers", "") is None
    assert ca.valid_edit(PAGE, "We build websites that bring customers", "We build websites that bring customers", "") == "no change"
