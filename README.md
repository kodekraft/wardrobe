# Wardrobe

[![CI](https://github.com/kodekraft/wardrobe/actions/workflows/ci.yml/badge.svg)](https://github.com/kodekraft/wardrobe/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-075B49)](LICENSE.md)
[![Rust 1.99 or later](https://img.shields.io/badge/Rust-1.99%2B-152622)](Cargo.toml)
[![Laravel for Rust 0.7](https://img.shields.io/badge/Laravel_for_Rust-0.7-075B49)](Cargo.toml)

Wardrobe is a private catalog for your clothes. Start a capture session and keep the camera open. Photograph each garment and its labels in any order, or import photos from your library. Unsent shots stay on the device until the server stores them. Choose **Done** to queue the batch for cataloging.

**Current milestone — private capture.** You can use it without an OpenAI key. Automatic cataloging, outfit decisions and wear tracking are planned.

[Quick start](#quick-start) · [Feature status](#feature-status) · [Testing](docs/testing.md) · [Troubleshooting](docs/troubleshooting.md)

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

               capture today  ·  build your wardrobe
```

## Feature status

| Workflow | Available in this branch | Planned work |
| --- | --- | --- |
| Capture | [Sign in, create a session and save photos](https://github.com/kodekraft/wardrobe/issues/1). [Keep the camera open, import several files and undo the last shot](https://github.com/kodekraft/wardrobe/issues/2). [Keep unsent shots on the device, resume uploads and finish with **Done**](https://github.com/kodekraft/wardrobe/issues/3) | — |
| Storage | Private photos, ordered positions, retries with the same upload key and deletion on **Undo last**. Unsent shots wait in browser storage, up to 512 MB | [Temporary label cleanup](https://github.com/kodekraft/wardrobe/issues/7) |
| Catalog | Browse saved shots by session. Each complete batch is queued once. The job only marks the batch ready, with no AI call | [Group garments](https://github.com/kodekraft/wardrobe/issues/4), [read labels](https://github.com/kodekraft/wardrobe/issues/5), [enhance front photos](https://github.com/kodekraft/wardrobe/issues/20) |
| Review | — | [Resolve uncertain matches](https://github.com/kodekraft/wardrobe/issues/6) |
| Closet | — | [Browse pieces](https://github.com/kodekraft/wardrobe/issues/8), [resume browsing](https://github.com/kodekraft/wardrobe/issues/9), [view details](https://github.com/kodekraft/wardrobe/issues/10), [log a wear and undo it](https://github.com/kodekraft/wardrobe/issues/11) |
| AI settings | — | [Choose models by function](https://github.com/kodekraft/wardrobe/issues/16), [check access](https://github.com/kodekraft/wardrobe/issues/17) |

## Design previews

These Figma screenshots show proposed workflows with sample garments. The current build uses a browser file picker.

| [Capture](https://www.figma.com/design/gD5lILVUuia37oA45faRQY?node-id=3-47) | [Review](https://www.figma.com/design/gD5lILVUuia37oA45faRQY?node-id=3-55) | [Closet](https://www.figma.com/design/gD5lILVUuia37oA45faRQY?node-id=12-80) |
| --- | --- | --- |
| ![Camera with a strip of recent shots](docs/images/capture.png) | ![Match one label to a jacket or sweatshirt](docs/images/review.png) | ![Closet grid with upload progress](docs/images/closet.png) |

## Architecture

[Laravel for Rust](https://laravel.com/rust/docs) serves Inertia pages built with React, TypeScript and Tailwind CSS. PostgreSQL stores account, session and batch data and the job queue. The capture disk stores image files. The browser keeps unsent shots in IndexedDB.

```mermaid
flowchart LR
    UI[Browser] --> App[Laravel for Rust]
    App --> DB[(PostgreSQL)]
    App --> Files[Private photo storage]
    UI --> Local[(Unsent shots in IndexedDB)]
    App --> Worker[Queue worker]
    Worker -. Planned enrichment .-> AI[OpenAI API]
```

See [architecture and project layout](docs/architecture.md) and the [planned AI pipeline](docs/ai-processing.md).

## Quick start

Use Rust 1.99 or later, Node.js 24.11+ in the 24.x series, npm and Docker with PostgreSQL 18. See [supported versions and alternatives](docs/development.md). Run the commands in a POSIX shell.

1. Clone the repository. If you already have a checkout, use its root directory.

   ```sh
   git clone https://github.com/kodekraft/wardrobe.git
   cd wardrobe
   npm ci
   ```

2. Start Docker. For a new local database, run the following command once. To reuse the container, run `docker start wardrobe-pg` instead.

   ```sh
   docker run -d --name wardrobe-pg \
     -e POSTGRES_PASSWORD=password -e POSTGRES_DB=laravel \
     -p 127.0.0.1:5432:5432 postgres:18-alpine
   docker exec wardrobe-pg pg_isready -U postgres
   ```

   Wait for `accepting connections`. Repeat the readiness check if necessary.

3. Create the local configuration without overwriting an existing file.

   ```sh
   test -f .env || cp .env.example .env
   ```

   For the container above, set this value in `.env`.

   ```dotenv
   DATABASE_URL=postgres://postgres:password@127.0.0.1:5432/laravel
   ```

4. **Only if `APP_KEY` is empty**, run `cargo run -- key:generate`. Keep an existing key. Replacing it can make encrypted data unreadable.

5. On a new development database, create the tables and seed the two demo accounts. Skip the seed command if they already exist.

   ```sh
   cargo run -- migrate
   cargo run -- db:seed
   npm run dev
   ```

6. Open [Wardrobe](http://localhost:8000). Sign in with `test@example.com` and `password`. Use demo credentials only on a private development machine.

Choose **Start a capture**. Allow camera access, then press the shutter for each shot. The camera stays open between shots. To import files, choose **Library** and select one or more JPEG, PNG or WebP files up to 12 MiB each. To remove the most recent shot, choose **Undo last**. Each shot is kept on the device before it appears in the strip. Uploads resume after a reload or when the connection returns. Choose **Done** when the batch is complete. The list of sessions shows stored, pending and failed shots. After **Done**, the batch accepts no new shots and **Undo last** is no longer available.

## Configuration and privacy

Use [configuration](docs/configuration.md) for automatic local sign-in, storage and database settings. Local capture needs neither Redis nor OpenAI. See [phone testing over HTTPS](docs/development.md#test-with-a-phone) before using `npm run dev:lan`.

The application restricts photos to the session owner. It currently keeps uploaded labels. Read [data retention](docs/data-retention.md) before using personal photos. See [security](SECURITY.md) to report a problem.

## Testing and contributing

Laravel runs tests on isolated database copies. See [testing](docs/testing.md) for permissions and commands. Run `npm run types:check` and `npm run check` for frontend changes.

[Notion](https://app.notion.com/p/44548552fbf7809db40fce8e709dfca7) holds requirements. [Figma](https://www.figma.com/design/gD5lILVUuia37oA45faRQY) holds design proposals. Both may require project access. [GitHub Issues](https://github.com/kodekraft/wardrobe/issues) tracks implementation.

Read [Contributing](CONTRIBUTING.md) for branch, review and documentation rules.

## License

[MIT](LICENSE.md)
