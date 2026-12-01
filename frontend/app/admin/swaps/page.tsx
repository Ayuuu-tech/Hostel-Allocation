import { redirect } from 'next/navigation';

// The swap queue moved to /manage/swaps (shared by admins and wardens).
export default function Page() {
  redirect('/manage/swaps');
}
