export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/web/primary-logo.png" alt="Palette Studio" className="h-12 w-auto" />
      </div>
      {children}
    </main>
  );
}
