import { expect, test } from "@playwright/test";

test.describe("GJSoftware Role-Dedicated Portals (Patient / Doctor / Pharmacist)", () => {
  test("Patient Portal verifies HN + Name, displays allergy card & medications, and rejects mismatch", async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /หน้าต่างสำหรับผู้ป่วย/ }).click();

    // 1. Wrong name must be rejected
    const inputs = page.locator("form input");
    await inputs.nth(0).fill("HN6901042");
    await inputs.nth(1).fill("ชื่อไม่ตรง");
    await page.getByRole("button", { name: "เข้าดูรายการยาของฉัน" }).click();
    await expect(page.locator(".toast")).toBeVisible();

    // 2. Valid HN + Name opens Patient Portal
    await inputs.nth(1).fill("นายสมชาย วัฒนากูล");
    await page.getByRole("button", { name: "เข้าดูรายการยาของฉัน" }).click();

    await expect(page.getByText("หน้าต่างสำหรับผู้ป่วย (Patient Portal)")).toBeVisible();
    await expect(page.getByText("บัตรแจ้งเตือนประวัติแพ้ยา (Allergy Card)")).toBeVisible();
    await expect(page.getByText("HN: HN6901042")).toBeVisible();
    await expect(page.getByText("สถานะการรับยาวันนี้")).toBeVisible();

    // 3. Logout returns to login screen
    await page.getByRole("button", { name: /ออกจากระบบผู้ป่วย/ }).click();
    await expect(page.getByRole("button", { name: /หน้าต่างสำหรับผู้ป่วย/ })).toBeVisible();
  });

  test("Doctor login automatically opens Doctor Clinical Workbench", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const inputs = page.locator("form input");
    await inputs.nth(0).fill("doctor1");
    await inputs.nth(1).fill("doc123");
    await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();

    await expect(page.getByText("หน้าต่างแพทย์ (Doctor Clinical Workbench)")).toBeVisible();
    await expect(page.getByRole("button", { name: /สั่งจ่ายยาใหม่ \(e-Prescription\)/ })).toBeVisible();
    await expect(page.getByText("ติดตามสถานะใบสั่งยาของแพทย์")).toBeVisible();
  });

  test("Pharmacist can open Pharmacist Verification & Dispensing Workbench", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const inputs = page.locator("form input");
    await inputs.nth(0).fill("pharm1");
    await inputs.nth(1).fill("pharm123");
    await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();

    await page.getByRole("button", { name: /หน้าต่างเภสัชกร/ }).click();
    await expect(
      page.getByText("หน้าต่างเภสัชกร (Pharmacist Verification & Dispensing Workbench)")
    ).toBeVisible();
    await expect(page.getByText("คิวงานห้องยาที่ต้องดำเนินการทันที")).toBeVisible();
  });
});
