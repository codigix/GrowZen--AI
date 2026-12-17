"""Google Ads Keyword Planner: search volume, competition, CPC bid ranges for a keyword."""
import logging

from ..config import get_settings

log = logging.getLogger("seo.google_ads")

ADS_TIMEOUT_SECONDS = 60  # a Google Ads request that has not answered by then gives up (it used to wait for the library's default, which can be many minutes)

# India / English by default (matches this platform's primary market); callers can override.
DEFAULT_LANGUAGE = "languageConstants/1000"  # English
DEFAULT_GEO_TARGET = "geoTargetConstants/2356"  # India


class GoogleAdsError(RuntimeError):
    pass


class GoogleAdsNotConfigured(GoogleAdsError):
    pass


class GoogleAdsRequestError(GoogleAdsError):
    def __init__(self, message: str, *, code: str | None = None, details: list[str] | None = None):
        super().__init__(message)
        self.code = code
        self.details = details or []


class _NeverRaised(Exception):
    pass


def _ads_exception():
    """The library's error class; when the package is not installed, a class nothing raises, so _client() can report the real reason (not a raw ImportError / HTTP 500)."""
    try:
        from google.ads.googleads.errors import GoogleAdsException
        return GoogleAdsException
    except ImportError:
        return _NeverRaised


def _client():
    settings = get_settings()
    if not settings.google_ads_enabled:
        raise GoogleAdsNotConfigured("Google Ads is not configured (missing developer token, OAuth credentials, or customer id).")

    try:
        from google.ads.googleads.client import GoogleAdsClient
    except ImportError as exc:
        raise GoogleAdsNotConfigured("The google-ads package is not installed on the server (pip install -r requirements.txt).") from exc

    config = {
        "developer_token": settings.google_ads_developer_token,
        "client_id": settings.google_ads_client_id,
        "client_secret": settings.google_ads_client_secret,
        "refresh_token": settings.google_ads_refresh_token,
        "use_proto_plus": True,
    }
    if settings.google_ads_login_customer_id:
        config["login_customer_id"] = settings.google_ads_login_customer_id
    try:
        return GoogleAdsClient.load_from_dict(config), settings.google_ads_customer_id
    except Exception as exc:  # malformed credentials in .env
        raise GoogleAdsNotConfigured(f"Google Ads credentials are invalid: {exc}") from exc


def _micros_to_currency(micros: int) -> float:
    return round(micros / 1_000_000, 2) if micros else 0.0


def _pct_change(old: int, new: int) -> float | None:
    if not old:
        return None
    return round(((new - old) / old) * 100, 2)


def _build_metrics(idea, include_monthly: bool) -> dict:
    metrics = idea.keyword_idea_metrics

    monthly_volumes = [
        {"year": mv.year, "month": mv.month.name, "monthly_searches": mv.monthly_searches}
        for mv in metrics.monthly_search_volumes
    ]

    three_month_change = None
    yoy_change = None
    if len(monthly_volumes) >= 4:
        three_month_change = _pct_change(monthly_volumes[-4]["monthly_searches"], monthly_volumes[-1]["monthly_searches"])
    if len(monthly_volumes) >= 13:
        yoy_change = _pct_change(monthly_volumes[-13]["monthly_searches"], monthly_volumes[-1]["monthly_searches"])

    result = {
        "keyword": idea.text,
        "avg_monthly_searches": metrics.avg_monthly_searches,
        "competition": metrics.competition.name,
        "competition_index": metrics.competition_index,
        "low_top_of_page_bid": _micros_to_currency(metrics.low_top_of_page_bid_micros),
        "high_top_of_page_bid": _micros_to_currency(metrics.high_top_of_page_bid_micros),
        "three_month_change": three_month_change,
        "yoy_change": yoy_change,
    }
    if include_monthly:
        result["monthly_search_volumes"] = monthly_volumes
    return result


_MONTH_NAMES = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"]


def history_range(months: int, today=None) -> tuple[tuple[int, int], tuple[int, int]]:
    """((start year, month), (end year, month)) for `months` complete months ending last month. Google keeps 4 years, so at most 48."""
    from datetime import date
    today = today or date.today()
    months = max(1, min(int(months), 48))
    end = today.year * 12 + (today.month - 1) - 1  # last month, as a month count
    start = end - (months - 1)
    return (start // 12, start % 12 + 1), (end // 12, end % 12 + 1)


def keyword_ideas(
    seed_keywords: list[str],
    *,
    limit: int = 50,
    include_monthly: bool = False,
    language: str = DEFAULT_LANGUAGE,
    geo_target: str | list[str] = DEFAULT_GEO_TARGET,
    page_url: str | None = None,
    history_months: int | None = None,
) -> list[dict]:
    """Keyword ideas + metrics for one or more seed keywords, via the Keyword Planner (GenerateKeywordIdeas). With `page_url`, Google reads that page and suggests the searches it is about.
    `history_months` asks for that many months of monthly history, ending last month (Google's default, when it is not given, is the last 12)."""
    GoogleAdsException = _ads_exception()

    client, customer_id = _client()
    service = client.get_service("KeywordPlanIdeaService")

    request = client.get_type("GenerateKeywordIdeasRequest")
    request.customer_id = customer_id
    request.language = language
    request.geo_target_constants.extend([geo_target] if isinstance(geo_target, str) else list(geo_target))  # one location, or several: Google adds them together
    request.keyword_plan_network = client.enums.KeywordPlanNetworkEnum.GOOGLE_SEARCH_AND_PARTNERS
    request.historical_metrics_options.include_average_cpc = True
    if history_months:
        (sy, sm), (ey, em) = history_range(history_months)
        months = client.enums.MonthOfYearEnum
        rng = request.historical_metrics_options.year_month_range
        rng.start.year, rng.start.month = sy, getattr(months, _MONTH_NAMES[sm - 1])
        rng.end.year, rng.end.month = ey, getattr(months, _MONTH_NAMES[em - 1])
    if page_url and seed_keywords:
        request.keyword_and_url_seed.url = page_url
        request.keyword_and_url_seed.keywords.extend(seed_keywords)
    elif page_url:
        request.url_seed.url = page_url
    else:
        request.keyword_seed.keywords.extend(seed_keywords)

    results = []
    try:
        response = service.generate_keyword_ideas(request=request, timeout=ADS_TIMEOUT_SECONDS)
        for idea in response:
            results.append(_build_metrics(idea, include_monthly))
            if limit and len(results) >= limit:
                break
    except GoogleAdsException as exc:
        messages = [error.message for error in exc.failure.errors]
        log.warning("Google Ads request failed: %s", messages)
        raise GoogleAdsRequestError("Google Ads request failed", code=exc.error.code().name, details=messages) from exc
    except Exception as exc:  # auth refresh failures, network errors, etc.
        log.warning("Google Ads call failed: %r", exc)
        raise GoogleAdsRequestError("Google Ads request failed", code=type(exc).__name__, details=[str(exc) or type(exc).__name__]) from exc
    return results


# Country code -> Google Ads geo target constant (the markets this platform serves; others fall back to the default).
GEO_TARGETS = {"IN": 2356, "US": 2840, "GB": 2826, "UK": 2826, "AU": 2036, "CA": 2124, "AE": 2784, "SG": 2702, "DE": 2276, "FR": 2250,
               "IT": 2380, "ES": 2724, "BR": 2076, "NL": 2528, "ID": 2360, "TR": 2792, "MX": 2484, "JP": 2392, "NZ": 2554, "ZA": 2710, "SA": 2682, "NG": 2566, "KE": 2404, "PK": 2586, "BD": 2050, "LK": 2144, "MY": 2458, "PH": 2608}


def geo_target_for(country: str | None) -> str:
    code = GEO_TARGETS.get((country or "").upper())
    return f"geoTargetConstants/{code}" if code else DEFAULT_GEO_TARGET


def geo_constants(names: list[str], country_code: str = "IN") -> dict[str, dict]:
    """The Google Ads location behind each place name (a city, a suburb, a region): {name: {resource, canonical, type}}. A name Google does not know is left out."""
    GoogleAdsException = _ads_exception()
    client, _customer = _client()
    service = client.get_service("GeoTargetConstantService")
    out: dict[str, dict] = {}
    for name in names:
        request = client.get_type("SuggestGeoTargetConstantsRequest")
        request.locale = "en"
        request.country_code = (country_code or "IN").upper()
        request.location_names.names.append(name)
        try:
            response = service.suggest_geo_target_constants(request=request, timeout=ADS_TIMEOUT_SECONDS)
        except GoogleAdsException as exc:
            log.warning("Google Ads location lookup failed for %s: %s", name, [e.message for e in exc.failure.errors])
            continue
        except Exception as exc:  # noqa: BLE001
            log.warning("Google Ads location lookup failed for %s: %r", name, exc)
            continue
        for s in response.geo_target_constant_suggestions:
            g = s.geo_target_constant
            out[name] = {"resource": g.resource_name, "canonical": g.canonical_name, "type": g.target_type}
            break  # the best match is first
    return out


def historical_metrics(keywords: list[str], *, geo_target: str | list[str] | None = DEFAULT_GEO_TARGET, language: str = DEFAULT_LANGUAGE) -> dict[str, dict]:
    """Exact monthly search volume, competition, average cost per click and top-of-page bid for each given keyword (not related ideas). `geo_target=None` asks for every location at once (the world)."""
    GoogleAdsException = _ads_exception()

    client, customer_id = _client()
    service = client.get_service("KeywordPlanIdeaService")
    request = client.get_type("GenerateKeywordHistoricalMetricsRequest")
    request.customer_id = customer_id
    request.language = language
    if geo_target:
        request.geo_target_constants.extend([geo_target] if isinstance(geo_target, str) else list(geo_target))
    request.keyword_plan_network = client.enums.KeywordPlanNetworkEnum.GOOGLE_SEARCH
    request.historical_metrics_options.include_average_cpc = True
    request.keywords.extend(keywords)
    out: dict[str, dict] = {}
    try:
        response = service.generate_keyword_historical_metrics(request=request, timeout=ADS_TIMEOUT_SECONDS)
        for res in response.results:
            m = res.keyword_metrics
            out[res.text.lower()] = {
                "volume": int(m.avg_monthly_searches or 0),
                "competition": m.competition.name,
                "competition_index": int(m.competition_index or 0),
                "cpc": round(_micros_to_currency(m.high_top_of_page_bid_micros) or 0, 2) or None,
                "cpc_low": round(_micros_to_currency(m.low_top_of_page_bid_micros) or 0, 2) or None,
                "cpc_avg": round(_micros_to_currency(m.average_cpc_micros) or 0, 2) or None,
                "monthly": [{"year": mv.year, "month": mv.month.name, "searches": int(mv.monthly_searches or 0)} for mv in m.monthly_search_volumes],  # the last 12 months, oldest first
            }
    except GoogleAdsException as exc:
        messages = [error.message for error in exc.failure.errors]
        log.warning("Google Ads metrics failed: %s", messages)
        raise GoogleAdsRequestError("Google Ads request failed", code=exc.error.code().name, details=messages) from exc
    except Exception as exc:
        log.warning("Google Ads metrics call failed: %r", exc)
        raise GoogleAdsRequestError("Google Ads request failed", code=type(exc).__name__, details=[str(exc) or type(exc).__name__]) from exc
    return out
