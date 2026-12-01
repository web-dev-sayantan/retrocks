# Retrocks

Retrocks gives your team two free tools for the sprint rituals you already run. Use a **Retro Board** to figure out what to change next sprint, and a **Pointing Poker Room** to estimate the work ahead. Create one, drop the link in chat, and everyone can join live without an account.

## Run a retro that leads somewhere

- **Start with a template.** Go with a classic retro, try Start / Stop / Continue or Sailboat, or make your own board.
- **Give everyone time to think.** Write anonymous cards in Private Mode, then reveal them together. Group similar cards and use Blind Voting to keep totals hidden until it’s time to discuss.
- **Keep the conversation moving.** Set a countdown, let people signal when they’re ready, and spotlight one topic at a time.
- **Leave with a plan.** Turn cards into action items, add owners, and mark them done as you follow up. Export the board as Markdown, CSV, or JSON, or print it.

## Play Pointing Poker

- **Line up the stories.** Add them to a queue and pick a Fibonacci, T-shirt size, or custom deck.
- **Vote privately, then reveal together.** If one person picks a 2 and someone else picks a 13, you’ve probably found a conversation worth having. Talk it through, run another round if needed, and save the estimate the team agrees on.
- **Pick up where you left off.** Close the room with a shareable summary of the estimates, and reopen it when there’s more work to size.

## A little less admin

Share the participant link with the team and the separate co-facilitator link with anyone helping run the session. There’s no account setup or tracking, and boards and rooms expire automatically. If you want a lasting record of a retro, export it before the board expires.

## For the technically curious

- **Solid 2.0, TypeScript, Vite, Tailwind CSS, and ui-sdk** power the app. Solid handles server rendering and gives live cards and votes fine-grained updates.
- **Cloudflare Workers** use SQLite-backed Durable Objects to store each board or room. The standalone Node.js option uses local SQLite and shares the same application logic.
- **HTTP handles changes.** WebSockets on Cloudflare and Server-Sent Events on Node push live updates. Signed cookies recognize returning participants, and capability links grant facilitator access without an account.

To run it locally, install dependencies with `pnpm install`, generate a secret with `openssl rand -base64 32`, and set it as `SESSION_SECRET` in a `.dev.vars` file at the repo root. Run `pnpm dev` and open [localhost on port 3002](http://127.0.0.1:3002).

See the [technical onboarding guide](docs/ONBOARDING.md) for the codebase and Node option, or the [Cloudflare guide](docs/cloudflare-workers-deployment.md) for deployment.
