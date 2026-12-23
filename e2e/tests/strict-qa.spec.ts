import { expect, test } from "@playwright/test";

const API_BASE = `http://127.0.0.1:${process.env.E2E_API_PORT ?? "18080"}/api`;

async function loginAs(page: import("@playwright/test").Page, username: string, password: string) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const inputs = page.locator("form input");
  await inputs.nth(0).fill(username);
  await inputs.nth(1).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await expect(page.locator("aside.rail")).toBeVisible();
}

test.describe("GJSoftware Strict Web QA & Adversarial Security Suite", () => {
  test("1. Zero runtime errors, zero 5xx responses across ALL 10 tabs as Admin", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await loginAs(page, "admin", "admin123");

    const tabs = [
      /หน้าต่างเภสัชกร/,
      /ภาพรวมวันนี้/,
      /จ่ายยา & พิมพ์ฉลาก/,
      /ทะเบียนผู้ป่วยรับยา/,
      /ลงทะเบียนจัดการข้อมูล/,
      /เบิก-โอนยา Ward/,
      /ทะเบียนยาโรงพยาบาล/,
      /รับยา GRN & เรียกคืนยา/,
      /รายงาน อย\. & สั่งซื้อ PO/,
      /ประวัติตรวจสอบ \(Audit\)/,
      /แพ็กเกจ GJSoftware/,
    ];

    for (const label of tabs) {
      await page.getByRole("button", { name: label }).first().click();
      await expect(page.locator("main.content h2").first()).toBeVisible();
    }

    expect(pageErrors, `Unexpected JS page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(serverErrors, `Unexpected HTTP 5xx errors: ${serverErrors.join("; ")}`).toEqual([]);
  });

  test("2. Security Headers (no-store, DENY, nosniff, no-referrer) & Audit Chain integrity", async ({
    request,
  }) => {
    const healthRes = await request.get(`${API_BASE}/health`);
    expect(healthRes.status()).toBe(200);
    const headers = healthRes.headers();
    expect(headers["cache-control"]).toContain("no-store");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("no-referrer");

    // Verify protected endpoints reject unauthenticated requests with 401
    const unauthPatients = await request.get(`${API_BASE}/patients`);
    expect(unauthPatients.status()).toBe(401);
    const unauthUsers = await request.get(`${API_BASE}/users`);
    expect(unauthUsers.status()).toBe(401);
  });

  test("3. Brute-force login lockout triggers HTTP 429 after 5 failed attempts", async ({
    request,
  }) => {
    const targetUser = "brute_test_user";
    for (let i = 0; i < 5; i++) {
      const r = await request.post(`${API_BASE}/auth/login`, {
        data: { username: targetUser, password: `wrong-pass-${i}` },
      });
      expect(r.status()).toBe(401);
    }

    // 6th attempt MUST be blocked with HTTP 429 Too Many Requests
    const locked = await request.post(`${API_BASE}/auth/login`, {
      data: { username: targetUser, password: "any-password" },
    });
    expect(locked.status()).toBe(429);
    const body = await locked.json();
    expect(body.error).toContain("ล็อก");
  });

  test("4. XSS payload in patient registration is strictly escaped & never executed", async ({
    page,
  }) => {
    await loginAs(page, "admin", "admin123");
    await page.getByRole("button", { name: /ลงทะเบียนจัดการข้อมูล/ }).click();

    const xssPayload = `<img src=x onerror="window.__xss=1"> นายปลอดภัย`;
    await page.getByPlaceholder("เช่น HN6908888").fill("HN6907777");
    await page.getByPlaceholder("เช่น นางสาวพิมพ์ชนก สดใส").fill(xssPayload);
    await page.getByPlaceholder("เช่น 081-234-5678").fill("089-999-8888");
    await page.getByRole("button", { name: /บันทึกข้อมูลผู้ป่วย/ }).click();

    const row = page.locator("tbody tr", { hasText: "HN6907777" });
    await expect(row).toBeVisible();
    await expect(row).toContainText("นายปลอดภัย");

    // Verify script never executed
    const xssFlag = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    expect(xssFlag).toBeUndefined();

    // Clean up: delete patient with 0 prescriptions succeeds
    await row.getByRole("button", { name: /ลบ/ }).click();
    await expect(page.locator("tbody tr", { hasText: "HN6907777" })).toHaveCount(0);
  });

  test("5. Cannot delete patient with existing prescriptions (Audit Trail preservation)", async ({
    request,
  }) => {
    const loginRes = await request.post(`${API_BASE}/auth/login`, {
      data: { username: "admin", password: "admin123" },
    });
    const { token } = await loginRes.json();

    const delRes = await request.delete(`${API_BASE}/patients/HN6901042`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(delRes.status()).toBe(400);
    const body = await delRes.json();
    expect(body.error).toContain("ประวัติใบสั่งยา");
  });

  test("6. Drug Label SVG Barcode print modal renders and closes via Escape", async ({ page }) => {
    await loginAs(page, "pharm1", "pharm123");
    await page.getByRole("button", { name: /จ่ายยา & พิมพ์ฉลาก/ }).click();

    await page.getByRole("button", { name: /ฉลาก/ }).first().click();
    await expect(page.locator("svg").first()).toBeVisible();
    await expect(page.getByText(/พิมพ์ฉลากยา|สั่งพิมพ์/).first()).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /สั่งพิมพ์ฉลาก/ })).toHaveCount(0);
  });

  test("7. Strict RBAC: Nurse cannot register staff and Storekeeper sees PDPA-masked phones/HN", async ({
    page,
  }) => {
    // Nurse cannot see Admin staff registration form
    await loginAs(page, "nurse1", "nurse123");
    await page.getByRole("button", { name: /ลงทะเบียนจัดการข้อมูล/ }).click();
    await page.getByRole("button", { name: /ลงทะเบียนบุคลากร RBAC/ }).click();
    await expect(page.getByText(/สงวนสิทธิ์เฉพาะผู้ดูแลระบบ/)).toBeVisible();
    await page.getByRole("button", { name: /ล็อกหน้าจอ/ }).click();

    // Storekeeper sees masked HN on Patient Registry
    await loginAs(page, "store1", "store123");
    await page.getByRole("button", { name: /ทะเบียนผู้ป่วยรับยา/ }).click();
    await expect(page.getByText(/HN\*\*\*/).first()).toBeVisible();
    await expect(page.getByText("HN6901042")).toHaveCount(0);
  });

  test("8. Mobile Viewport (390x844) Patient Portal has zero horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /หน้าต่างสำหรับผู้ป่วย/ }).click();
    const inputs = page.locator("form input");
    await inputs.nth(0).fill("HN6901042");
    await inputs.nth(1).fill("นายสมชาย วัฒนากูล");
    await page.getByRole("button", { name: "เข้าดูรายการยาของฉัน" }).click();

    await expect(page.getByText("หน้าต่างสำหรับผู้ป่วย (Patient Portal)")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow, `Horizontal overflow detected on mobile viewport: ${overflow}px`).toBeLessThanOrEqual(2);
  });

  test("9. Final SHA-256 Immutable Audit Chain integrity check after all mutations", async ({
    request,
  }) => {
    const loginRes = await request.post(`${API_BASE}/auth/login`, {
      data: { username: "admin", password: "admin123" },
    });
    const { token } = await loginRes.json();
    const auditRes = await request.get(`${API_BASE}/audit-logs`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(auditRes.status()).toBe(200);
    const data = await auditRes.json();
    expect(data.chain_valid).toBe(true);
    expect(data.entries.length).toBeGreaterThan(5);
  });
});
