import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function Page() {
  return (
    <div className="flex min-h-svh w-full items-center justify-center p-6 md:p-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl">
                Registration successful!
              </CardTitle>
              <CardDescription>Your HROS account is ready</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Your account has been created successfully. You can now sign
                in using your registered email address and password.
              </p>
              <a
                href="/auth/login"
                className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-4"
              >
                Go to sign in
              </a>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}