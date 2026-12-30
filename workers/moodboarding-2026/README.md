# moodboarding-2026

A password gate for the 2026 moodboarding wrapped, served at `vaporwavemall.com/moodboarding-2026/`.

- **Content is not in this repo.** The repo is public and the page is not. `index.html`, `data.json` and the `.webp` files live in the `moodboarding-2026` KV namespace. Never commit them, and never commit the password.
- **Password:** the `PASSWORD` Worker secret. Without it, the Worker answers 503. Changing it signs everyone out.
- **Sessions:** a signed, HttpOnly cookie that lasts 30 days. Password attempts are limited to about 10 a minute per IP address.

## Change the password

```sh
npx wrangler secret put PASSWORD --config workers/moodboarding-2026/wrangler.jsonc
```

## Update a file

```sh
npx wrangler kv key put index.html --path ./index.html --binding CONTENT --remote --config workers/moodboarding-2026/wrangler.jsonc
```

KV can take a minute to show a change everywhere, and browsers keep images for a day.

## Take it down

```sh
npx wrangler delete --config workers/moodboarding-2026/wrangler.jsonc
```

Remove the deploy step from `.github/workflows/deploy.yml` too, or the next push brings it back.
