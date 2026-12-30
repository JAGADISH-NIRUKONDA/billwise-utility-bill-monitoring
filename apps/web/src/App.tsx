import { useState } from 'react';
import DashboardLayout from './components/DashboardLayout';
import LoginPage from './components/LoginPage';

export default function App() {
  const [adminEmail, setAdminEmail] = useState<string | null>(null);

  if (!adminEmail) {
    return <LoginPage onLoginSuccess={(email) => setAdminEmail(email)} />;
  }

  return (
    <DashboardLayout
      adminEmail={adminEmail}
      onLogout={() => setAdminEmail(null)}
    />
  );
}
