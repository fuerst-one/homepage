# Automatic deployments

Enabled on 17 November 2026 for the `fuerst-one/homepage` repository.

- Vercel project `fuerst-one-homepage` builds `apps/web` from `main` and assigns
  successful production deployments to `https://fuerst.one`. Both repository
  `vercel.json` files allow Git deployments. The project's ignored-build command
  is unset; restoring `exit 0` would hold builds again.
- Coolify application `homepage-knowledge-sync` runs the image
  `ghcr.io/fuerst-one/homepage-knowledge-sync` (build pack "Docker Image") and
  never builds. Since 14 December 2026 the workflow
  `.github/workflows/deploy-knowledge-sync.yml` builds `ops/knowledge/Dockerfile`
  on GitHub's runners with the repository root as context, pushes the image
  tagged with the commit SHA, sets that tag on the application through
  Coolify's API and starts the deployment. It runs only for pushes to `main`
  that touch the paths the Dockerfile copies. Before that date every push built
  on the production host, a 7.6 GB machine shared with other tenants that went
  down on 8 December 2026 from parallel builds.
- The application's auto-deploy setting is off, so the workflow is the only
  thing that deploys it. The push-only repository webhook to Coolify's manual
  GitHub endpoint no longer deploys the worker. Preview deployment remains
  disabled for the worker.
- Coolify's own health check is enabled for the worker: command
  `node --import tsx scripts/notion.ts health`, 60-second interval, 15-second
  timeout, 3 retries, 300-second start period, matching the Dockerfile's
  `HEALTHCHECK`. A Docker Image application cannot read the Dockerfile, so
  without it a deployment would replace the running container without waiting.
  A worker deployment therefore takes about five and a half minutes and keeps
  the old container until the new one is healthy. Coolify accepts no redirects
  or pipes in that command.
- `.github/workflows/deploy-image.yml` holds the build, deploy and prune jobs;
  `deploy-web.yml` and `deploy-knowledge-sync.yml` call it with their own image,
  Dockerfile, Coolify application and path filter. A new path copied by a
  Dockerfile must be added to its workflow's filter, or the image goes stale.

After pushing, check the Vercel production deployment's source SHA and READY
state, then the workflow run and the Coolify deployment it queued: image tag
equal to the pushed SHA, finished state and container health. A push that
touches none of the worker's paths starts no worker deployment.

To roll the worker back, set an older commit SHA as the application's image tag
(Coolify UI, or `PATCH /api/v1/applications/<uuid>` with
`docker_registry_image_tag`) and deploy. GHCR keeps the newest 15 versions.

AI eligibility, provider budgets and consent controls are independent of these
settings. Deployment changes do not enable AI or modify its rollout percentage.
The database remains a separate persistent Coolify resource and is not rebuilt
by repository pushes. Schema migrations require their own release preparation.

A Coolify deployment can hang. On 2026-11-24 deployment 1239 (`4a06e58`) stayed
"in progress" after its container had started, later deployments queued behind
it, and at 11:59 UTC the application went `exited:unhealthy` with no container
left, so the worker was down until 12:22. The removed container took its logs
with it, and the cause is unknown; the health check's own conditions were met
just before. If a deployment stays in progress well past the 300-second health
start period, save `docker logs` of the worker container first, then cancel the
deployment and start the queue: on the server,
`docker exec coolify php artisan tinker` with
`ApplicationDeploymentQueue::find(<id>)->update(['status' => 'cancelled-by-user'])`
followed by `queue_next_deployment(Application::find(24))`. Coolify's UI
"Cancel" and "Redeploy" buttons do the same.

To hold releases again, disable Vercel Git deployments and the
`Deploy knowledge sync` workflow before pushing further commits. Application rollback should
preserve the database and any enquiries received since the release.
