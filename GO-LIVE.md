# Going live: Movi on its own domain, in Google Search, with Google AdSense

The code is ready. Ads are off and nothing loads until a publisher ID is set. These are the steps that only
the owner can do (buying the domain, the Google accounts), each followed by the one command that finishes it.

## 0. The film posters and ads (settled)
TMDB's [API terms](https://www.themoviedb.org/api-terms-of-use) count advertising as commercial use, which needs a written
agreement with TMDB. Movi no longer needs one: titles, genres and descriptions come from Wikidata and Wikipedia, and
**setting the AdSense ID switches the posters over by itself.** From then on the site loads nothing from TMDB, doesn't
link to it or credit it. (Wikipedia's own "fair use" posters are not used in either case.) Films show a free picture from Wikimedia
Commons where there is one (with its author and licence), and otherwise a poster drawn by Movi. To see how that looks
before deciding, run the command in step 2 of "AdSense" on your own computer, open the site, and undo it with
`python3 tools/go_live.py --adsense off`.

So the choice is yours to make: official posters and no ads, or ads and Movi's own posters.

**More free pictures (optional).** About 4,400 picture files that Wikidata names for films had not been checked when this was
written, because Wikimedia Commons answers only a few questions a minute. Their films show a drawn poster until then. To
go on where it stopped, run the commands under "The film database" in the README; the second one is the slow one, and it
asks only about files the site doesn't show yet. Run it as often as you like: it says how many are left.

## 1. Domain (planned name: `movi`)
1. Buy the domain from any registrar (e.g. Cloudflare, Porkbun, Namecheap).
2. Add these DNS records at the registrar:
   - four `A` records for `@`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - four `AAAA` records for `@`: `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - one `CNAME` record for `www` pointing to `ngcoding10.github.io`
3. Run `python3 tools/go_live.py --domain <your-domain>` and push to the branch GitHub Pages publishes.
   It writes `docs/CNAME` and moves every canonical link, share tag, sitemap and robots.txt to the new address.
4. GitHub: repo Settings → Pages → Custom domain shows the domain; tick **Enforce HTTPS** once the certificate is ready.
   Also verify the domain under your account Settings → Pages, so no one else can claim it.
   The old `ngcoding10.github.io` address then redirects to the new one by itself.
5. Sign-in uses the shared Firebase project `combination-23e84`. Add the new domain (and `www.` with it) in:
   - Firebase console → Authentication → Settings → **Authorized domains**
   - Google Cloud console → Security → reCAPTCHA → the App Check key → **Domains**
   - the shared backend, [backend-combination](https://github.com/ngcoding10/backend-combination): add the new address to the
     `CORS` list in `functions/index.js` and deploy the functions. **Easy to miss:** the list only allows the github.io
     addresses, so without this every server feature (AI matching in To rank, Delete my data) fails on the new domain.
   Without these, sign-in and saving to the cloud stop working on the new address.
6. **Rankings kept only in the browser (demo mode, not signed in) do not move with the domain.** Signed-in rankings are
   in the cloud and are fine.

## 2. Google Search Console
Movi can be found by Google as it is; this only makes it faster and shows you how it does.
1. Open <https://search.google.com/search-console>, choose **URL prefix** and enter the site's address, `/` at the end included
   (`https://ngcoding10.github.io/movi/` today, or the new domain).
2. Under **HTML tag**, copy the tag, run `python3 tools/go_live.py --google-verify '<the tag>'`, push, wait for the page to be
   published, and press Verify. (With your own domain, the DNS method under **Domain** works too and needs no tag.)
3. Under **Sitemaps**, add `sitemap.xml`, `lists/sitemap.xml` and `guides/sitemap.xml`.
4. Under **URL inspection**, paste the home page and the lists page and press **Request indexing**.
What Google can list: the home page, the text pages, the movie lists and the guides. Films, profiles and rankings inside the app are not
pages of their own, on purpose: 433,000 pages with hardly anything on them would harm the site in search.

## 3. AdSense
1. Sign up at <https://adsense.google.com> with your Google account (name, address, payment and tax details).
   Apply with the site's **own domain**. On `ngcoding10.github.io` every project shares one address, so AdSense would review
   them all as one site, and `ads.txt` and `robots.txt` are only read at the root of that address, not in this folder.
   The account holder must be 18 or older (otherwise a parent or guardian signs up).
2. Run `python3 tools/go_live.py --adsense ca-pub-XXXXXXXXXXXXXXXX` (the ID from AdSense → Account → Settings) and push.
   It sets the ID in `docs/config.js`, writes `docs/ads.txt`, adds the verification tag AdSense looks for on the home page, and
   takes everything from TMDB off the site (section 0). `python3 tools/site_mode.py --check` says whether every page follows.
3. In AdSense → Sites, add the domain and request review. Approval usually takes from a few days to a few weeks.
4. In AdSense → Privacy & messaging, create the **European regulations** consent message (Google's own, free). The
   privacy page already says one is shown to visitors from the EEA, the UK and Switzerland.
   Create the **US state regulations** message there too: it gives visitors the opt-out link those laws ask for.
5. After approval, either switch on **Auto ads** for the site (no more steps), or make Display ad units under
   Ads → By ad unit and put them in the ad spaces the list pages already have:
   `python3 tools/go_live.py --slot default=1234567890`. A space with no unit stays hidden, so there are never empty boxes.
   Ads appear on the movie lists only. The app itself, the sign-in screen and the error page never load ad code: AdSense
   doesn't allow ads on screens without content of their own.
