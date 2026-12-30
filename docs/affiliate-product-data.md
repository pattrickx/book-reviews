---
name: affiliate-product-data
description: Use when filling product data from an affiliate API.
version: 1.0.0
---

# Affiliate Product Data

Build product records for publishable affiliate pages (reviews, catalogs) from the official affiliate API. The record is only as trustworthy as its source: an unverified field is shown as pending, never guessed.

## When to Use

- A review or catalog entry needs the product name, image, current price, previous price, discount or the affiliate URL.
- A user gives a short affiliate link (for example `link.amazon.*`) and expects the product to be filled in.

Don't use for one-off price checks (use web search) or consumer price alerts (use the price-monitor skill).

## Always-on rules

- Use the program's official API client (Amazon: the Creators API client, `amazon_creatorsapi`, from the `python-amazon-paapi` package). Never scrape product HTML: selectors break silently and scraping breaches program terms. Old scraping extractors in a project are references for the field list, not for the method.
- Credentials come from environment variables by name only (for Amazon: `CREATORS_CREDENTIAL_ID`, `CREATORS_CREDENTIAL_SECRET`, `CREATORS_VERSION`, `CREATORS_PARTNER_TAG`, `CREATORS_COUNTRY`, `CREATORS_THROTTLING`). Never print, log, or paste values into chat.
- The partner/affiliate tag belongs to one associate account. Before publishing links for a client, confirm with the owner which tag applies. Reusing another person's tag on a client's page misattributes commission and is a publishing blocker.
- Pick the buy-box winner offer that has a price; otherwise the first offer with a price. If no offer has a price, the record is `no_offer`; do not publish a price.
- Previous price is set only when it is greater than the current price; otherwise it is null. Discount = (previous - current) / previous, rounded to one decimal.
- Resolve short links with GET, not HEAD (HEAD often returns 404 on short-link hosts). Validate the ASIN format (10 characters) and the tag in the resolved URL before storing it.
- Without credentials or a verified response, the record status is `pending` and it has no publishable call to action. Never mark `verified` from a short link alone.
- Batch lookups: deduplicate ASINs and respect the API's per-request limit and throttling setting.
- A product page returning 503 to automated fetches is not a reason to fall back to scraping; keep the record pending and say so.

## Procedure

1. Resolve the short link to a canonical product URL and extract the ASIN. Stop on a mismatch between the link and the ASIN you expect.
2. Look up the ASIN batch through the official client with the price, image, and listing fields.
3. Map the response to the record: name, primary image URL, current price, previous price (rule above), discount, affiliate URL built with the confirmed tag.
4. Set the status: `verified` only with a real API response and a confirmed tag; `no_offer` when no priced offer exists; `pending` otherwise.
5. Cross-check at least one ASIN against a known reference output before trusting the mapping (same ASIN, same price and image).

## Pitfalls

- A tag from a personal account silently ends up on a client's page; confirm the tag first.
- Showing the example or demo ASINs of a project as if they were real products.
- Treating an empty offer list as an error page or the reverse; `no_offer` is a valid outcome.
- Storing the previous price when it is not higher than the current one; it produces negative discounts.

## Verification

- [ ] Credentials are read by name from the environment; no values in logs or chat.
- [ ] Tag confirmed by the owner for the publishing context.
- [ ] One ASIN matches a reference result (name, image, price).
- [ ] Pending and no-offer records have no publishable call to action.
