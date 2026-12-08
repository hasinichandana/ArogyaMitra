const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailFormat(email) {
  const cleaned = String(email || '').trim();
  if (!cleaned) return 'Please enter your email address.';
  if (!EMAIL_PATTERN.test(cleaned)) return 'Please enter a valid email address.';
  return '';
}

export function validatePasswordPolicy(password) {
  const value = String(password || '');
  if (value.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (new TextEncoder().encode(value).length > 72) {
    return 'Password must not exceed 72 bytes.';
  }
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    return 'Password must include at least one letter and one number.';
  }
  return '';
}
