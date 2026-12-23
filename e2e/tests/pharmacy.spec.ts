import { expect, test } from "@playwright/test";

async function loginAs(page: import("@playwright/test").Page, username: string, password: string) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const inputs = page.locator("form input");
  await inputs.nth(0).fill(username);
  await inputs.nth(1).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await expect(page.locator("aside.rail")).toBeVisible();
}

test.describe("GJSoftware Hospital Pharmacy E2E", () => {
  test("login as pharmacist and verify dashboard KPIs & navigation", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");

    await expect(page.getByText("ภาพรวมวันนี้").first()).toBeVisible();
    await expect(page.locator("main.content .sheet").first()).toBeVisible();
    await expect(page.locator("aside.rail")).toContainText("เภสัช");
  });

  test("global barcode scanner focuses via '/' shortcut and resolves drug lot", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");

    await page.keyboard.press("/");
    const scanInput = page.locator("header.topbar .scan-bar input");
    await expect(scanInput).toBeFocused();

    await scanInput.fill("GJ-LOT-MORP-YS2");
    await scanInput.press("Enter");

    await expect(page.getByText("ผลการสแกน:")).toBeVisible();
    await expect(page.getByText(/Morphine/i).first()).toBeVisible();
  });

  test("closed-loop e-Prescription drawer creates and advances prescription", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");

    await page.getByRole("button", { name: /จ่ายยา & พิมพ์ฉลาก/ }).click();
    await page.getByRole("button", { name: /สั่งจ่ายยาใหม่/ }).click();

    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible();

    const textInputs = drawer.locator('input[class="input"]');
    await textInputs.nth(0).fill("HN6909999");
    await textInputs.nth(1).fill("นายทดสอบ ระบบจ่ายยา");

    await drawer.locator("button.btn-primary").click();

    const rxRow = page.locator("tbody tr", { hasText: "HN6909999" });
    await expect(rxRow).toBeVisible();
    await expect(rxRow).toContainText("นายทดสอบ ระบบจ่ายยา");

    // Advance newly created prescription from ordered -> verified
    await rxRow.getByRole("button", { name: /ยืนยันตรวจใบสั่งยา/ }).click();
    await expect(rxRow.getByRole("button", { name: /จัดยาเสร็จสิ้น/ })).toBeVisible();
  });

  test("patient registry shows medication history drawer and pre-fills repeat prescription", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");

    await page.getByRole("button", { name: /ทะเบียนผู้ป่วยรับยา/ }).click();
    await expect(page.getByText("ทะเบียนผู้ป่วยและประวัติการรับยา")).toBeVisible();

    const patientRow = page.locator("tbody tr", { hasText: "HN6901042" });
    await expect(patientRow).toBeVisible();
    await patientRow.getByRole("button", { name: /ดูประวัติรับยา/ }).click();

    const drawer = page.locator(".drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("ประวัติการรับยาย้อนหลัง");
    await expect(drawer).toContainText("HN6901042");

    // 1-click repeat prescription pre-fills HN
    await drawer.getByRole("button", { name: /สั่งจ่ายยาใหม่ให้ผู้ป่วยรายนี้/ }).click();
    await expect(page.locator(".drawer h3")).toContainText("สั่งจ่ายยาใหม่");
    await expect(page.locator('.drawer input[class="input"]').nth(0)).toHaveValue("HN6901042");
  });

  test("drug recall trace locates affected lots and dispensed patients", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");

    await page.getByRole("button", { name: /รับยา GRN & เรียกคืนยา/ }).click();
    await page.getByRole("button", { name: /ตรวจสอบย้อนกลับ/ }).click();

    await expect(page.getByText("คงเหลือในคลัง")).toBeVisible();
    await expect(page.getByText("จ่ายให้ผู้ป่วยแล้ว")).toBeVisible();
  });
});
