"""Reading a pasted customer list: columns in any order, numbers and dates the way people write them."""
from datetime import date

import pytest

from app.services import people_list as pl

TODAY = date(2026, 12, 31)


def read(text, country="IN"):
    return pl.read(text, country, TODAY)


def rows(text, country="IN"):
    return [(r["name"], r["phone"], r["email"], r["served_on"], r["note"], r["why"]) for r in read(text, country)["rows"]]


def test_columns_copied_from_excel_may_be_in_any_order_and_the_return_date_counts():
    text = "Sr No\tBooking Date\tCustomer Name\tMobile No.\tReturn Date\tOutfit\tAmount\n1\t20/12/2026\tPRIYA KULKARNI\t98220 11223\t29/12/2026\tBridal lehenga\t12,500\n2\t21/12/2026\trahul patil\t+91 98220-11224\t\tSherwani\t4000\n"
    assert rows(text) == [("Priya Kulkarni", "919822011223", None, date(2026, 12, 29), "Bridal lehenga", None),
                          ("Rahul Patil", "919822011224", None, None, "Sherwani", None)]  # booked, but not back yet: the booking day does not stand in for it


def test_a_column_called_return_is_known_by_the_dates_in_it():
    assert rows("Name,WhatsApp,Return,Pickup\nAsha Jadhav,9822011223,30-12-2026,27-12-2026")[0][3] == date(2026, 12, 30)


def test_without_headings_and_one_per_line():
    assert rows("Priya Kulkarni\t9822011223\t29 Dec 2026\nRahul Patil\t9822011224\t30 Dec")[1][:4] == ("Rahul Patil", "919822011224", None, date(2026, 12, 30))
    assert rows("1. priya kulkarni 98220 11223\n2) Rahul Patil - 098220 11224\nAsha, asha@Example.com") == [
        ("Priya Kulkarni", "919822011223", None, None, None, None), ("Rahul Patil", "919822011224", None, None, None, None), ("Asha", None, "asha@example.com", None, None, None)]


def test_headings_in_marathi_and_hindi():
    assert rows("नाव\tमोबाईल\tतारीख\nप्रिया कुलकर्णी\t9822011223\t29/12/2026")[0][:4] == ("प्रिया कुलकर्णी", "919822011223", None, date(2026, 12, 29))
    assert rows("नाम,फोन\nराहुल,9822011224")[0][:2] == ("राहुल", "919822011224")


@pytest.mark.parametrize("raw,want", [("98220 11223", "919822011223"), ("+91-98220-11223", "919822011223"), ("098220 11223", "919822011223"), ("0091 98220 11223", "919822011223"), ("919822011223", "919822011223"),
                                      ("'9822011223", "919822011223"), ("9822011223.0", "919822011223"), ("020 2712 3456 / 98220 11223", "919822011223"), ("+971 50 123 4567", "971501234567"), ("+234 803 123 4567", "2348031234567")])
def test_a_number_becomes_what_whatsapp_takes(raw, want):
    assert pl.number(raw, "IN") == (want, None)


@pytest.mark.parametrize("raw,why", [("9.82201E+09", "Excel shortened"), ("2027123456", "landline"), ("98220112", "8 digits instead of 10"), ("12345", "too short"), ("9822011223456", "13 digits")])
def test_what_is_wrong_with_a_number_is_said(raw, why):
    got, said = pl.number(raw, "IN")
    assert got is None and why in said


def test_a_line_that_cannot_be_used_says_why_and_the_rest_is_read():
    got = rows("Name\tMobile\nPriya\t9822011223\nLand Line\t020 27123456\nNobody\t\n\t\nTotal\t")
    assert [(g[0], g[5]) for g in got] == [("Priya", None), ("Land Line", "This is a landline: WhatsApp needs a mobile number"), ("Nobody", "No WhatsApp number or email"), ("Total", "No WhatsApp number or email")]


def test_someone_who_is_in_the_list_twice_is_asked_once_for_the_last_order():
    d = read("Name\tMobile\tReturn date\tOutfit\nPriya\t9822011223\t01/12/2026\tSaree\nPriya K\t+91 98220 11223\t28/12/2026\tLehenga")
    assert d["twice"] == 1 and [(r["served_on"], r["note"]) for r in d["rows"]] == [(date(2026, 12, 28), "Lehenga")]


def test_dates_are_day_first_unless_the_list_shows_otherwise():
    assert rows("Name,Mobile,Date\nA B,9822011223,05/12/2026")[0][3] == date(2026, 12, 5)
    assert [r[3] for r in rows("Name,Mobile,Date\nA B,9822011223,12/05/2026\nC D,9822011224,12/28/2026")] == [date(2026, 12, 5), date(2026, 12, 28)]
    assert rows("Name,Mobile,Date\nA B,9822011223,2026-12-05")[0][3] == date(2026, 12, 5)
    assert rows("Name,Mobile,Date\nA B,9822011223,03/01")[0][3] is None and rows("Name,Mobile,Date\nA B,9822011223,05/12/1996")[0][3] is None  # no year, and years ago


def test_a_birthday_or_a_bill_number_is_not_taken_for_something_else():
    got = rows("Bill No\tName\tPhone\tDate of birth\n9811122233\tPriya Kulkarni\t9822011223\t05/12/1990")
    assert got == [("Priya Kulkarni", "919822011223", None, None, None, None)]


def test_a_long_list_is_cut_and_the_rest_is_counted():
    d = read("Name\tMobile\n" + "\n".join(f"Customer {chr(65 + i % 26)}\t98{i:08d}" for i in range(pl.MAX_ROWS + 7)))
    assert len(d["rows"]) == pl.MAX_ROWS and d["more"] == 7


@pytest.mark.parametrize("text", ["", "   \n\n", "\t\t\n", "\"", "Name\tMobile", "just some words", "🙂", "a" * 5000])
def test_odd_text_never_breaks_the_reader(text):
    assert all(r["why"] or r["phone"] or r["email"] for r in read(text)["rows"])
