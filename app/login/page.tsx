import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginScreen } from "@/components/account/LoginScreen";
import { safeNextPath } from "../next-path";
import { currentUserId } from "../session";

export const metadata: Metadata = { title: "Log in" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: Props) {
  const next = safeNextPath((await searchParams).next);
  if (await currentUserId()) redirect(next ?? "/chat");
  return <LoginScreen next={next} />;
}
