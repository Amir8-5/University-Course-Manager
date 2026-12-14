import { auth } from "@clerk/nextjs/server";
import { Dashboard } from "@/components/Dashboard";
import { Landing } from "@/components/Landing";
import { isGuest } from "@/lib/guest";

export default async function Home() {
  const { userId } = await auth();
  if (!userId && !(await isGuest())) return <Landing />;
  return <Dashboard />;
}
