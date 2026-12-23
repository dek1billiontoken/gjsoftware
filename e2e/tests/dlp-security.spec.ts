import { expect, test } from "@playwright/test";
import * as fs from "fs";

async function loginAs(page: import("@playwright/test").Page, username: string, password: string) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const inputs = page.locator("form input");
  await inputs.nth(0).fill(username);
  await inputs.nth(1).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await expect(page.locator("aside.rail")).toBeVisible();
}

test.describe("GJSoftware DLP & PDPA Protection E2E", () => {
  test("DLP status center, watermarked CSV export, and 1-click screen lock", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");

    // 1. Verify DLP Status Center in Audit tab
    await page.getByRole("button", { name: /ประวัติตรวจสอบ \(Audit\)/ }).click();
    await expect(page.getByText("ศูนย์ป้องกันข้อมูลรั่วไหล (DLP & PDPA)")).toBeVisible();
    await expect(page.getByText("DLP Active")).toBeVisible();
    await expect(page.getByText(/AES-256-GCM/)).toBeVisible();
    await expect(page.getByText("Hash Chain ถูกต้องสมบูรณ์")).toBeVisible();

    // 2. Verify Watermarked CSV export for pharmacist
    await page.getByRole("button", { name: /รายงาน อย\. & สั่งซื้อ PO/ }).click();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /ส่งออก CSV \(อย\.\)/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("gjsoftware_fda_controlled_drugs.csv");

    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    if (filePath) {
      const content = fs.readFileSync(filePath, "utf-8");
      expect(content).toContain("CONFIDENTIAL - GJSOFTWARE HOSPITAL DLP");
      expect(content).toContain("pharm1");
    }

    // 3. Verify 1-click Lock Screen clears session
    await page.getByRole("button", { name: /ล็อกหน้าจอ/ }).click();
    await expect(page.getByRole("button", { name: "เข้าสู่ระบบ" })).toBeVisible();
  });

  test("PDPA masks patient identity and blocks CSV export for Storekeeper role", async ({ page }) => {
    await loginAs(page, "store1", "store123");

    // Patient names & HN must be masked for Storekeeper
    await page.getByRole("button", { name: /จ่ายยา & พิมพ์ฉลาก/ }).click();
    await expect(page.getByText(/HN\*\*\*/).first()).toBeVisible();

    // CSV Export must be blocked by DLP (403)
    await page.getByRole("button", { name: /รายงาน อย\. & สั่งซื้อ PO/ }).click();
    await page.getByRole("button", { name: /ส่งออก CSV \(อย\.\)/ }).click();

    await expect(page.locator(".toast")).toBeVisible();
    await expect(page.locator(".toast")).toContainText(/สิทธิ์|DLP|forbidden|role/i);
  });
});
