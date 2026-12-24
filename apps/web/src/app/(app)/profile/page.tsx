'use client';
import { ProfilePage } from '../../../me/ProfilePage';

/** `/profile`: signed-in players only; signed-out visitors go to /signin and come back. */
export default function Page() {
  return <ProfilePage />;
}
