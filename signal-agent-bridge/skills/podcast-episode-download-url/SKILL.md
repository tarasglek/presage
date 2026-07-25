---
name: podcast-episode-download-url
description: Use when the user provides a podcast, Snipd, Apple Podcasts, Spotify, Pocket Casts, Overcast, episode page, RSS, or OPML link and wants the original episode audio URL for downloading.
---

# Podcast Episode Download URL

## Overview

Find the canonical podcast feed, match the requested episode, then return the RSS `<enclosure url="...">` audio file. Prefer feed data over app/share pages because it gives the real downloadable MP3/M4A URL.

## Workflow

1. Identify what the input is:
   - RSS/Atom feed: parse directly.
   - OPML: extract `<outline xmlUrl="...">` feed URLs, then parse feeds.
   - Episode/show web page: look for `<link rel="alternate" type="application/rss+xml">` or site RSS links.
   - App/share URL (Snipd, Apple, Spotify, Overcast, Pocket Casts): use search snippets/page metadata to infer show + episode title, then find the public RSS feed.
2. Parse candidate feeds and match by exact title first, then normalized title/subtitle/description text.
3. Return:
   - episode title
   - show/feed title
   - episode page if available
   - enclosure URL (download URL)
   - feed URL used
4. Verify the enclosure with `curl -I -L "$URL"` and check for `audio/*` or a sane `content-type`/redirect.

## Quick Commands

Find RSS links on a page:
```bash
python3 - <<'PY' 'https://example.com/episode'
import sys, requests, bs4
url=sys.argv[1]
h=requests.get(url,headers={'User-Agent':'Mozilla/5.0'},timeout=20).text
soup=bs4.BeautifulSoup(h,'html.parser')
for l in soup.find_all('link'):
    if 'rss' in (l.get('type','')+l.get('title','')+l.get('href','')).lower():
        print(l.get('href'))
PY
```

Parse a feed and search episodes:
```bash
python3 - <<'PY' 'https://feed.url/rss' 'episode title words'
import sys, re, requests, xml.etree.ElementTree as ET
feed, q = sys.argv[1], sys.argv[2].lower()
xml=requests.get(feed,headers={'User-Agent':'Mozilla/5.0'},timeout=30).content
root=ET.fromstring(xml)
ns={'itunes':'http://www.itunes.com/dtds/podcast-1.0.dtd'}
for item in root.findall('.//item'):
    def text(tag):
        e=item.find(tag)
        return ''.join(e.itertext()) if e is not None else ''
    title=text('title')
    hay=' '.join([title,text('description'),text('{http://www.itunes.com/dtds/podcast-1.0.dtd}subtitle')]).lower()
    enc=item.find('enclosure')
    if q in hay and enc is not None:
        print('title:', title)
        print('page:', text('link'))
        print('audio:', enc.get('url'))
        print('feed:', feed)
PY
```

Extract feeds from OPML:
```bash
python3 - <<'PY' file.opml
import sys, xml.etree.ElementTree as ET
root=ET.parse(sys.argv[1]).getroot()
for o in root.findall('.//outline'):
    u=o.get('xmlUrl')
    if u: print(u)
PY
```

## Snipd / Cloudflare Pattern

Snipd share pages often return HTTP 403 to scripts. Do not stop there.

Use Brave Search:
```bash
/path/to/brave-search/search.js "<snipd-url>" -n 20
/path/to/brave-search/search.js "<distinct snippet phrase> podcast" -n 20
```

Then:
- Use snippets to identify likely show/episode/title phrases.
- Search exact phrases plus `podcast` or show names.
- Fetch the show RSS directly when found.
- Match the episode in RSS and extract `<enclosure url>`.

Example result format:
```text
Episode: Accidental Tech Podcast #422: Sell a Third Box
Page: https://atp.fm/422
Audio: https://traffic.libsyn.com/atpfm/atp422.mp3
Feed: https://atp.fm/rss
```

## Common Mistakes

- Returning an app deep link instead of the enclosure audio URL.
- Trusting a search result title without verifying against RSS.
- Giving up on Snipd/Cloudflare 403 instead of using indexed snippets.
- Matching only episode numbers; many feeds include duplicate trailers/bonus episodes.
- Forgetting `curl -I -L` verification before claiming the URL is downloadable.
