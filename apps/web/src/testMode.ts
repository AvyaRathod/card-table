/**
 * Test mode: for reviewing every game's UI and UX on one phone. When it is on, pass-and-play setup seats the whole table
 * and asks only for your own name; the other seats are filled in. It is never on in production builds, and it is turned
 * on in code (this file) only, not from anything the app shows.
 */
const TEST_MODE_IN_CODE = true;

export const TEST_MODE = process.env.NODE_ENV !== 'production' && TEST_MODE_IN_CODE;
