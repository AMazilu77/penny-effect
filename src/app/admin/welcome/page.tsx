// The admin welcome, any time (D-030): the same note new admins get by email.
import { Card } from "@/components/ui/Card";
import { requirePermission } from "@/lib/admin";
import { welcomeFor } from "@/lib/admin-welcome-load";
import { WelcomeNote } from "../WelcomeNote";

export default async function AdminWelcomePage() {
  const staff = await requirePermission("admin.access");
  const content = await welcomeFor(staff);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Welcome</h1>
      <Card>
        <WelcomeNote content={content} />
      </Card>
    </div>
  );
}
