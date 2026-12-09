<script lang="ts">
  import { APP_NAME, APP_VERSION } from '#lib/config';
  import { BrandLogo, Button } from '#lib/components/ui';
</script>

<svelte:head>
  <title>About · Settings | {APP_NAME}</title>
</svelte:head>

<section class="peel-card sec-card" data-setting-id="about-version" aria-labelledby="about-heading">
  <div class="about-brand">
    <BrandLogo height={30} />
    <span class="version-pill">v{APP_VERSION}</span>
  </div>

  <p class="about-copy">
    Peel is a private, self-hosted personal finance app. Your database, receipt photos, and backups stay on your own server under <code>/data</code> with zero telemetry.
  </p>

  <div class="about-links">
    <Button
      href="https://github.com/aljaz-h/peel/blob/main/CHANGELOG.md"
      variant="secondary"
      size="sm"
    >
      Changelog
    </Button>
    <Button
      href="https://github.com/aljaz-h/peel/blob/main/docs/vps.md"
      variant="outline"
      size="sm"
    >
      VPS &amp; Update Guide
    </Button>
    <Button
      href="https://github.com/aljaz-h/peel/blob/main/docs/connections.md"
      variant="outline"
      size="sm"
    >
      Connections Guide
    </Button>
    <Button
      href="https://github.com/aljaz-h/peel/blob/main/LICENSE"
      variant="outline"
      size="sm"
    >
      License (AGPL-3.0)
    </Button>
  </div>
</section>

<style>
  .sec-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .about-brand {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .version-pill {
    padding: 4px 12px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    color: var(--muted);
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .about-copy {
    font-size: 0.9375rem;
    color: var(--muted);
    line-height: 1.5;
  }

  .about-links {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
</style>
