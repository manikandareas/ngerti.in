// Each changed file has its own patch, just like the project's diff endpoint.
const files = [
  {
    path: 'src/SignupForm.css',
    hunk: `@@ -1,5 +1,16 @@
 .signup-form {
   display: grid;
   gap: 12px;
-  padding-bottom: 16px;
+  --clearance: calc(16px + var(--notice-height, 0px));
+  padding-bottom: var(--clearance);
+}
+
+.signup-form button {
+  scroll-margin-bottom: var(--clearance);
+}
+
+@media (max-width: 480px) {
+  .signup-form button {
+    min-height: 48px;
+  }
 }`,
  },
  {
    path: 'src/CookieNotice.tsx',
    hunk: `@@ -1,6 +1,20 @@
-import { useState } from 'react'
+import { useLayoutEffect, useRef, useState } from 'react'
\x20
 export function CookieNotice() {
   const [open, setOpen] = useState(true)
-  return open && <Notice onClose={() => setOpen(false)} />
+  const banner = useRef<HTMLDivElement>(null)
+  useLayoutEffect(() => {
+    if (!banner.current) return
+    const root = document.documentElement.style
+    const observer = new ResizeObserver(([entry]) => {
+      const height = entry.target.getBoundingClientRect().height
+      root.setProperty('--notice-height', height + 'px')
+    })
+    observer.observe(banner.current)
+    return () => {
+      observer.disconnect()
+      root.removeProperty('--notice-height')
+    }
+  }, [open])
+  return open && <Notice ref={banner} onClose={() => setOpen(false)} />
 }`,
  },
  {
    path: 'tests/signup.spec.ts',
    hunk: `@@ -1,2 +1,12 @@
 import { test, expect } from '@playwright/test'
\x20
+for (const width of [320, 375, 430]) {
+  test(\`signup at \${width}px\`, async ({ page }) => {
+    await page.setViewportSize({ width, height: 720 })
+    await page.goto('/signup')
+    await page.getByLabel('Email').fill('alex@example.org')
+    await expect(page.getByText('Cookie preferences')).toBeVisible()
+    await page.getByRole('button', { name: 'Join' }).click()
+    await expect(page.getByText('You’re on the list')).toBeVisible()
+  })
+}`,
  },
]

export const changes = files.map(({ path, hunk }) => ({
  path,
  status: 'M',
  added: hunk.match(/^\+/gm)?.length ?? 0,
  removed: hunk.match(/^-/gm)?.length ?? 0,
  patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${hunk}\n`,
}))
