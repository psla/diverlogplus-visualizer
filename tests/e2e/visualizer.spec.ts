import { expect, test } from "@playwright/test";

test.describe("DiverLog+ Visualizer E2E & Golden Screenshots", () => {
  test("renders overview dashboard, filters dives, toggles units & theme, and matches desktop screenshots", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    await expect(page.getByTestId("overview-dashboard")).toBeVisible();
    await expect(page.getByTestId("dive-log-table").locator("tbody tr")).toHaveCount(12);

    // Golden screenshot: Desktop Dark Overview
    await expect(page).toHaveScreenshot("overview-desktop-dark.png");

    // Switch to Light mode and verify golden screenshot
    await page.getByTestId("theme-toggle").click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await expect(page).toHaveScreenshot("overview-desktop-light.png");

    // Toggle back to Dark mode and test Metric -> Imperial toggle
    await page.getByTestId("theme-toggle").click();
    await expect(page.getByTestId("unit-toggle")).toContainText("Metric");
    await page.getByTestId("unit-toggle").click();
    await expect(page.getByTestId("unit-toggle")).toContainText("Imperial");
    await expect(page.getByTestId("dive-log-table")).toContainText("ft");

    // Test search filter
    await page.getByTestId("dive-search-input").fill("Coral Arch");
    await expect(page.getByTestId("dive-log-table").locator("tbody tr")).toHaveCount(2);
    await page.getByTestId("dive-search-input").fill("");
    await expect(page.getByTestId("dive-log-table").locator("tbody tr")).toHaveCount(12);
  });

  test("opens dive detail with interactive profile chart and matches screenshots", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    // Click the first dive row
    await page.getByTestId("dive-log-table").locator("tbody tr").first().click();
    await expect(page.getByTestId("dive-detail-view")).toBeVisible();
    await expect(page.getByTestId("profile-telemetry-readout")).toBeVisible();

    // Golden screenshot: Dive Detail Dark
    await expect(page).toHaveScreenshot("dive-detail-desktop-dark.png");

    // Light mode screenshot of Dive Detail
    await page.getByTestId("theme-toggle").click();
    await expect(page).toHaveScreenshot("dive-detail-desktop-light.png");
  });

  test("supports incremental backup download and checkpoint tracking", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");

    await page.getByRole("button", { name: /Backup & Sync/i }).click();
    await expect(page.getByTestId("backup-sync-view")).toBeVisible();
    await expect(page.getByTestId("incremental-pending-count")).toHaveText("12 / 12 dives");

    // Golden screenshot: Backup & Sync Dark
    await expect(page).toHaveScreenshot("backup-sync-desktop-dark.png");

    // Trigger incremental backup download and verify checkpoint updates pending count to 0 / 12
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download Incremental Backup/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^diverlog-backup-.*\.zip$/);
    await expect(page.getByTestId("incremental-pending-count")).toHaveText("0 / 12 dives");

    // Reset checkpoint restores 12 / 12
    await page.getByRole("button", { name: /Reset Checkpoint/i }).click();
    await expect(page.getByTestId("incremental-pending-count")).toHaveText("12 / 12 dives");
  });

  test("renders responsive mobile viewport cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByTestId("overview-dashboard")).toBeVisible();
    await expect(page).toHaveScreenshot("overview-mobile-dark.png");
  });
});
