"""The designed post picture: the logo, the search, the services and the area come from the profile and nothing else (offline)."""
import io

import pytest
from PIL import Image, ImageDraw

from app.services import post_image as pi, post_template as pt


class Shop:
    name, primary_category, website = "Rental House", "Dress rental service", None
    city, area, address = "pune", None, "RK Studio kesnand road wagholi pune, Pune, 412207"
    services = [{"name": "Lehenga Rental"}, {"name": "rental cloths"}, {"name": "cloths on rent in wagholi"}, {"name": "Bridal Wear Rental"}, {"name": "Party Wear Rental"}]
    logo = None


def _jpg(color=(120, 60, 80)):
    out = io.BytesIO()
    Image.new("RGB", (1200, 900), color).save(out, "JPEG")
    return out.getvalue()


def _logo():
    im = Image.new("RGB", (400, 300), (255, 255, 255))
    ImageDraw.Draw(im).rectangle((100, 100, 300, 180), fill=(26, 16, 83))
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()


@pytest.mark.parametrize("layout", pi.AUTO_PHOTO)
@pytest.mark.parametrize("title", ["Choosing the Right Lehenga for Rent", "word " * 40, "", "शादी के लिए लहंगा किराए पर"])
def test_every_design_renders_for_short_long_and_hindi_headings(layout, title):
    for logo in (_logo(), None, b"broken"):
        data = pi.for_business(Shop, title=title, body="Try a lehenga on at our studio. It takes an hour. " * 4, background=_jpg(), points=["Bridal Wear Rental"], logo=logo, layout=layout)
        im = Image.open(io.BytesIO(data))
        assert im.size == (1200, 900) and im.format == "JPEG" and len(data) < pi.MAX_BYTES


def test_only_the_locality_and_city_are_printed():
    assert pt.short_place(Shop) == "Wagholi, Pune"

    class Other(Shop):
        area, city, address = "Pimpri-Chinchwad, Pune,", "Pimpri-Chinchwad", "Office 514, MIDC"
    assert pt.short_place(Other) == "Pimpri-Chinchwad, Pune"

    class Bare(Shop):
        address = "12 Main Road, Pune"
    assert pt.short_place(Bare) == "Pune"


def test_the_subject_and_the_services_come_from_the_profile():
    about = pt.subject(Shop, "Choosing the Right Lehenga for Rent", "Lehenga rental for weddings.")
    assert about == "Lehenga Rental"
    tags = pt.chips(Shop, about, None)
    assert about not in tags and "Bridal Wear Rental" in tags and len(tags) == len(set(tags)) <= 3
    assert pt.subject(Shop, "Hello", "Nothing in common") == "Dress Rental"  # Google's category as people say it
    assert pt.service_names(Shop) == ["Lehenga Rental", "Rental Clothes", "Bridal Wear Rental", "Party Wear Rental"]  # "on rent" and "rental" are one


def test_only_real_services_are_printed_and_the_ones_the_post_names_come_first():
    tags = pt.chips(Shop, "Lehenga Rental", ["Book Early For Size", "Return After Your Event", "Designer Party Wear Rental"])
    assert tags[0] == "Party Wear Rental" and set(tags) <= set(pt.service_names(Shop))


def test_a_line_is_printed_whole_or_not_at_all():
    long = "To make the most of your visit, bring the occasion date, the event type and any shoes or jewellery you plan to wear on the day itself."
    assert pt._lead(f"{long} It takes an hour. Come ready and try on what you like.", "Before You Visit") == "Come ready and try on what you like."
    assert pt._lead(f"{long} It takes an hour.", "Before You Visit") == ""  # "It" says nothing on its own
    assert pt._lead("Planning your look for the festival? Visit us.", "Festival looks") == "Planning your look for the festival?"


def test_a_bare_place_at_the_end_of_a_heading_is_left_off():
    assert pt._without_place("Wedding Outfit Fitting Checklist Wagholi", Shop) == "Wedding Outfit Fitting Checklist"
    assert pt._without_place("Republic Day Bridal Wear in Wagholi", Shop) == "Republic Day Bridal Wear in Wagholi"
    assert pt._without_place("Lehengas Wagholi", Shop) == "Lehengas Wagholi"  # too short to cut
    assert pt._proper("calls for indian bridal wear in wagholi, pune", Shop) == "calls for Indian bridal wear in Wagholi, Pune"


def test_the_logo_is_cut_out_and_a_photo_is_refused():
    im = pt._clean_logo(_logo())
    assert im.size[0] <= 210 and im.size[1] <= 90
    out = io.BytesIO()
    Image.merge("RGB", [Image.effect_noise((300, 300), 120).resize((300, 300)) for _ in range(3)]).resize((64, 64), Image.NEAREST).resize((300, 300), Image.NEAREST).save(out, "PNG")
    assert pt._clean_logo(out.getvalue()) is None


def test_the_websites_logo_is_found_once_and_a_dead_site_is_no_error(monkeypatch):
    import httpx
    from app.services import net
    asked = []

    def serve(req):
        asked.append(str(req.url))
        if req.url.path == "/logo.png":
            return httpx.Response(200, content=_logo())
        return httpx.Response(200, text='<img src="/a.jpg" alt="shop"><img src="/logo.png" class="site-logo">')
    monkeypatch.setattr(net, "site_client", lambda *a, **k: httpx.Client(transport=httpx.MockTransport(serve)))
    assert pt.site_logo("https://logo-test.example")
    n = len(asked)
    assert pt.site_logo("https://logo-test.example") and len(asked) == n == 2

    def dead(*a, **k):
        raise httpx.ConnectError("down")
    monkeypatch.setattr(net, "site_client", dead)
    assert pt.site_logo("https://dead.example") is None and pt.site_logo(None) is None


def test_the_words_are_printed_in_the_font_of_the_app():
    for paths in (pi.FONTS_BOLD, pi.FONTS_SEMI, pi.FONTS_REG):
        assert pi.Path(paths[0]).is_file()  # kept with the app: no server needs it installed
        assert pi._font(paths, 30, "Designer Lehenga Rentals – Wagholi’s café, 20% & more").getname()[0].startswith("Barlow")
    assert [pt._font("Lehenga", w, 30).getname() for w in (700, 600, 500)] == [("Barlow", "Bold"), ("Barlow SemiBold", "Regular"), ("Barlow", "Regular")]
    assert pi.clean_text("Bridal wear from ₹500 a day") == "Bridal wear from Rs.500 a day"  # a sign Barlow does not have would be an empty box
    assert pi.clean_text("शादी के लिए लहंगा") == "शादी के लिए लहंगा"  # with its vowel signs
    assert not pi._in_barlow("₹") and not pi._in_barlow("श")
