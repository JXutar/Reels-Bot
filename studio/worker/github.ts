import type { Env } from "./env";

/** Ask GitHub Actions to render one reel (workflow: .github/workflows/studio-render.yml). */
export async function dispatchRender(env: Env, reelId: string) {
  const base = env.MOCK_BASE ? `${env.MOCK_BASE}/github` : "https://api.github.com";
  const r = await fetch(`${base}/repos/${env.GITHUB_REPO}/actions/workflows/studio-render.yml/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "reel-studio", "content-type": "application/json",
    },
    body: JSON.stringify({ ref: env.GITHUB_BRANCH || "main", inputs: { reel_id: reelId } }),
  });
  if (r.status !== 204) {
    const text = await r.text();
    throw new Error(`GitHub refused to start the render (${r.status}): ${text.slice(0, 200)}`);
  }
}
