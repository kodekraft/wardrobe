```
                         ___
                        /   \
                        \__  |
                           \ |
                  __________\|__________
                 /                      \
                /                        \
               /__________________________\

  __      __  _      ___   ___   ___   ___   ___   ___
  \ \ /\ / / /_\    | _ \ |   \ | _ \ / _ \ | _ ) | __|
   \ V  V / / _ \   |   / | |) ||   /| (_) || _ \ | _|
    \_/\_/ /_/ \_\  |_|_\ |___/ |_|_\ \___/ |___/ |___|

        snap it once  ·  catalog it automatically  ·  wear it more
```

# Wardrobe

Wardrobe is a private catalog for the clothes you own. Take quick photos of each garment and its tags. The app groups the photos, reads the labels and builds a record for each piece. Then use the catalog to decide what to wear, pack, buy, skip, sell or donate.

The app is built on [Laravel for Rust](https://laravel.com/rust/docs) with an Inertia, React, TypeScript and Tailwind frontend.

## What it does

- **Capture:** Keep the camera open and take shots in any order. The app saves each shot to private storage before it confirms the shot. If an upload fails, retry it. A retry never makes a duplicate.
- **Catalog:** The app groups photos by garment and reads brand, size and care labels. Your manual edits always win over extracted values. _(In progress)_
- **Review:** The app asks you only about uncertain labels or conflicting values. _(Planned)_
- **Closet and wear log:** Browse your closet on a phone, open a garment and log a wear with Undo. _(Planned)_

Each user sees only their own batches and photos. Another account gets a 404.

The work is tracked in [GitHub Issues](https://github.com/kodekraft/wardrobe/issues). Each issue links to its PRD in Notion.

## Requirements

- Rust 1.99 or later (`rustc --version`)
- Node.js 22.18+, 24.11+ or 26+ (`node --version`)
- Docker Desktop, for Postgres
- The `laravel` CLI. If you do not have it, use `cargo run -- <command>` in its place.

Redis is not necessary. Sessions, the cache and the queue use the database.

## Local setup

1. Clone the repository:

   ```sh
   git clone https://github.com/kodekraft/wardrobe.git
   cd wardrobe
   ```

2. Start Docker Desktop. Then start Postgres 18:

   ```sh
   docker run -d --name wardrobe-pg \
     -e POSTGRES_PASSWORD=password -e POSTGRES_DB=laravel \
     -p 5432:5432 postgres:18-alpine
   ```

3. Make sure Postgres accepts connections:

   ```sh
   docker exec wardrobe-pg pg_isready -U postgres
   ```

4. If you do not have a `.env` file, copy the example file. If you have one, do not overwrite it, because it holds your `APP_KEY`. Instead, add any keys from `.env.example` that are missing, such as `CAPTURE_DISK=local`.

   ```sh
   cp .env.example .env
   ```

5. In `.env`, set the database URL to match the container:

   ```sh
   DATABASE_URL=postgres://postgres:password@127.0.0.1:5432/laravel
   ```

6. If `APP_KEY` in `.env` is empty, generate a key. If it has a value, skip this step. A new key logs out all sessions and makes encrypted values unreadable.

   ```sh
   laravel key:generate
   ```

7. Install the frontend packages:

   ```sh
   npm install
   ```

8. Create the tables and the demo accounts:

   ```sh
   laravel migrate
   laravel db:seed
   ```

9. Start the server, the queue worker and Vite together:

   ```sh
   npm run dev
   ```

10. Open <http://localhost:8000>. If `AUTO_LOGIN_EMAIL` is set, you go directly to your capture batches.

### Automatic sign-in

You are the only user, so the app can sign you in automatically. Set this value in `.env`:

```sh
AUTO_LOGIN_EMAIL=test@example.com
```

The app then signs in that account on each visit and hides **Log out**. Automatic sign-in works only when `APP_ENV` is `local` (or `testing`). In any other environment, the app ignores the value and requires login.

To require login again, make the value empty and restart `npm run dev`.

Accounts and owner checks stay active. Each batch still belongs to one account, so you can turn on login later without a data change.

### Demo accounts

| Email | Password | Use |
| --- | --- | --- |
| `test@example.com` | `password` | Main account. Use it for `AUTO_LOGIN_EMAIL`. |
| `second@example.com` | `password` | Use it to check that one account cannot see another account's photos. Make `AUTO_LOGIN_EMAIL` empty first. |

### Photo storage

Photos go to the disk that `CAPTURE_DISK` names. The default is `local`, which writes to `storage/app/private`. The app does not serve this folder publicly. Only the owner can get a photo, through an authorized route.

To use S3 later, enable the `s3` feature in `Cargo.toml`, set the `AWS_*` values and change `CAPTURE_DISK`. You do not have to change the code.

## Tests and checks

Postgres must be running before you run the tests.

```sh
DATABASE_URL=postgres://postgres:password@127.0.0.1:5432/laravel cargo test
cargo clippy --all-targets -- -D warnings
cargo fmt --check
npm run types:check
npm run check
npm run build
```

To run one group of tests, add a filter, for example `cargo test capture`.

CI runs the same checks against a Postgres 18 service. The workflow is in `.github/workflows/ci.yml`.

## Useful commands

| Command | Result |
| --- | --- |
| `laravel route:list` | Lists all routes |
| `laravel migrate:status` | Shows which migrations have run |
| `laravel migrate:fresh --seed` | Drops all tables, migrates again and seeds the demo accounts |
| `laravel queue:work` | Processes queued jobs (`npm run dev` already starts it) |
| `npm run check:fix` | Fixes frontend lint and format problems |

## Stop or reset the local database

- Stop Postgres and keep the data: `docker stop wardrobe-pg`
- Start it again: `docker start wardrobe-pg`
- Delete the container and all of its data: `docker rm -f wardrobe-pg`

## Project layout

| Path | Contents |
| --- | --- |
| `src/app.rs` | App configuration, migrations, auth, routing and middleware |
| `src/routes/` | Web, API and channel routes |
| `src/http/handlers/` | Request handlers, organized by resource |
| `src/models/` | Models, with their policies and factories |
| `src/config/` | Configuration structs, including the capture disk |
| `database/migrations/` | Forward-only migrations |
| `resources/js/pages/` | Inertia React pages |
| `tests/` | HTTP feature tests |
| `product/` | Product owner and designer role guides |

## Contributing

- Make one branch for each issue, from `main`. Open a pull request that closes the issue.
- After the pull request merges or closes, delete the branch on GitHub and on your machine.
- Before you open a pull request, run all the checks in [Tests and checks](#tests-and-checks).
- Read `AGENTS.md` for code conventions and the writing standard.

## License

This project uses the MIT license. See `LICENSE.md`.
