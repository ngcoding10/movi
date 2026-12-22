# Going live: Movi on its own domain, with Google AdSense

The code is ready, but **read section 0 first**. Ads are off and nothing loads until a publisher ID is set. These are the steps that only
the owner can do (buying the domain, the Google account), each followed by the one command that finishes it.

## 0. Before you turn ads on: the film posters
**Do not switch ads on until this is settled.** Movi's posters and some descriptions come from the TMDB API. TMDB's
[API terms](https://www.themoviedb.org/api-terms-of-use) count earning money from a site that uses it, **advertising
included**, as commercial use, which needs a separate written agreement with TMDB. Ways forward:
- ask TMDB for a commercial agreement (and add ads only once it is signed), or
- run Movi without ads, or
- drop the TMDB posters and descriptions.

About 2,900 other posters are loaded straight from English Wikipedia (`upload.wikimedia.org/wikipedia/en/…`). Those files
are mostly there under "fair use" for the Wikipedia article itself, so they are not licensed for Movi either, and
Wikimedia turns some of the requests away. Re-running `tools/fetch_tmdb_posters.py` with a key may replace some of them.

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

## 2. AdSense
1. Sign up at <https://adsense.google.com> with your Google account (name, address, payment and tax details).
   Apply with the site's **own domain**. On `ngcoding10.github.io` every project shares one address, so AdSense would review
   them all as one site, and `ads.txt` and `robots.txt` are only read at the root of that address, not in this folder.
   The account holder must be 18 or older (otherwise a parent or guardian signs up).
2. Run `python3 tools/go_live.py --adsense ca-pub-XXXXXXXXXXXXXXXX` (the ID from AdSense → Account → Settings) and push.
   It writes `docs/ads.txt`, puts the ID in the ads loader and adds the verification tag AdSense looks for on the home page.
3. In AdSense → Sites, add the domain and request review. Approval usually takes from a few days to a few weeks.
4. In AdSense → Privacy & messaging, create the **European regulations** consent message (Google's own, free). The
   privacy page already says one is shown to visitors from the EEA, the UK and Switzerland.
   Create the **US state regulations** message there too: it gives visitors the opt-out link those laws ask for.
5. After approval, either switch on **Auto ads** for the site (no more steps), or make Display ad units under
   Ads → By ad unit and put them in the ad spaces this site already has:
   `python3 tools/go_live.py --slot default=1234567890` (one unit for every space), or one per space by name: the spaces on the home page and the list pages all use `default`.
   A space with no unit stays hidden, so there are never empty boxes.
