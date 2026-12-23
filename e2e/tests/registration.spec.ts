import { expect, test } from "@playwright/test";

test.describe("GJSoftware Patient & Staff Registration E2E", () => {
  test("Admin registers a new patient and staff doctor, then both log in cleanly", async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    // 1. Login as Admin
    const loginInputs = page.locator("form input");
    await loginInputs.nth(0).fill("admin");
    await loginInputs.nth(1).fill("admin123");
    await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
    await expect(page.locator("aside.rail")).toBeVisible();

    // 2. Open "ลงทะเบียนจัดการข้อมูล" and register a new patient
    await page.getByRole("button", { name: /ลงทะเบียนจัดการข้อมูล/ }).click();
    await expect(page.getByText("ลงทะเบียนและจัดการข้อมูลผู้ป่วย / บุคลากร")).toBeVisible();

    await page.getByPlaceholder("เช่น HN6908888").fill("HN6908888");
    await page.getByPlaceholder("เช่น นางสาวพิมพ์ชนก สดใส").fill("นางสาวพิมพ์ชนก สดใส");
    await page.getByPlaceholder("เช่น 081-234-5678").fill("081-234-5678");
    await page.getByPlaceholder("เช่น Penicillin, Aspirin").fill("Aspirin");
    await page.getByRole("button", { name: /บันทึกข้อมูลผู้ป่วย/ }).click();

    const patientRow = page.locator("tbody tr", { hasText: "HN6908888" });
    await expect(patientRow).toBeVisible();
    await expect(patientRow).toContainText("นางสาวพิมพ์ชนก สดใส");
    await expect(patientRow).toContainText("แพ้: Aspirin");

    // 3. Switch to Staff Registration subtab and register a new Doctor
    await page.getByRole("button", { name: /ลงทะเบียนบุคลากร RBAC/ }).click();
    await page.getByPlaceholder("เช่น doctor2").fill("doctor2");
    await page.getByPlaceholder("••••••").fill("doc2pass");
    await page.getByPlaceholder("เช่น นพ.ภาคิน ใจเย็น").fill("นพ.ภาคิน ใจเย็น");
    await page.getByRole("button", { name: /^ลงทะเบียนบุคลากร$/ }).click();

    const staffRow = page.locator("tbody tr", { hasText: "doctor2" });
    await expect(staffRow).toBeVisible();
    await expect(staffRow).toContainText("นพ.ภาคิน ใจเย็น");

    // 4. Lock screen and verify newly registered patient can log in via Patient Portal
    await page.getByRole("button", { name: /ล็อกหน้าจอ/ }).click();
    await page.getByRole("button", { name: /หน้าต่างสำหรับผู้ป่วย/ }).click();
    const portalInputs = page.locator("form input");
    await portalInputs.nth(0).fill("HN6908888");
    await portalInputs.nth(1).fill("นางสาวพิมพ์ชนก สดใส");
    await page.getByRole("button", { name: "เข้าดูรายการยาของฉัน" }).click();

    await expect(page.getByText("HN: HN6908888")).toBeVisible();
    await expect(page.getByText("แพ้ยา: Aspirin")).toBeVisible();

    // 5. Logout Patient Portal and verify newly registered Doctor can log in to Doctor Workbench
    await page.getByRole("button", { name: /ออกจากระบบผู้ป่วย/ }).click();
    await page.getByRole("button", { name: /แพทย์ \/ เภสัชกร/ }).click();
    const docInputs = page.locator("form input");
    await docInputs.nth(0).fill("doctor2");
    await docInputs.nth(1).fill("doc2pass");
    await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();

    await expect(page.getByText("หน้าต่างแพทย์ (Doctor Clinical Workbench)")).toBeVisible();
    await expect(page.locator("aside.rail")).toContainText("นพ.ภาคิน ใจเย็น");
  });
});
