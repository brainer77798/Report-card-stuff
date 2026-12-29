import { expect, test } from '@playwright/test';

// These checks only read the pages. They never submit a form, so no account is created and no email is sent.

test('sign-in page shows the form and links to sign-up and password recovery', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
    'href',
    '/signup',
  );
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/forgot-password',
  );
});

test('sign-up page offers the account types and the required fields', async ({ page }) => {
  await page.goto('/signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(3);
  await expect(page.getByText('School administrator', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Full name/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Email address/ })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Password', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Confirm password/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
});

test('password recovery page asks for an email address', async ({ page }) => {
  await page.goto('/forgot-password');
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Email address/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send recovery code' })).toBeVisible();
});

test('a page that needs a session sends a visitor to sign-in', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});
