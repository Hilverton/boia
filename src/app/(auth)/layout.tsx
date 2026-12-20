export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6">
        <span className="text-2xl font-bold text-[#3ECF8E]">Palette Studio</span>
      </div>
      {children}
    </main>
  );
}
