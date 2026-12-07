import React, { useState } from 'react';
import { type EmployeeTab, type ManagerTab, TopNav } from './components/TopNav';
import { AppProvider } from './context/AppContext';
import { useApp } from './context/useApp';
import { EmployeeAvailabilityScreen } from './screens/EmployeeAvailabilityScreen';
import { EmployeeMyShiftsScreen } from './screens/EmployeeMyShiftsScreen';
import { LoginScreen } from './screens/LoginScreen';
import { ManagerScheduleReviewScreen } from './screens/ManagerScheduleReviewScreen';
import { ManagerShiftsRulesScreen } from './screens/ManagerShiftsRulesScreen';

const AuthenticatedShell: React.FC = () => {
  const { currentUser, selectedWeekId, resetCounter } = useApp();
  const [managerTab, setManagerTab] = useState<ManagerTab>('shifts-rules');
  const [employeeTab, setEmployeeTab] = useState<EmployeeTab>('availability');

  if (!currentUser) return null;

  const isManager = currentUser.userRole === 'Manager';
  const screenResetKey = `${currentUser.id}-${selectedWeekId}-${resetCounter}`;

  return (
    <div className="min-h-screen bg-slate-50">
      <TopNav
        activeManagerTab={managerTab}
        onSelectManagerTab={setManagerTab}
        activeEmployeeTab={employeeTab}
        onSelectEmployeeTab={setEmployeeTab}
      />

      {isManager ? (
        managerTab === 'shifts-rules' ? (
          <ManagerShiftsRulesScreen key={screenResetKey} />
        ) : (
          <ManagerScheduleReviewScreen key={screenResetKey} />
        )
      ) : employeeTab === 'availability' ? (
        <EmployeeAvailabilityScreen key={screenResetKey} />
      ) : (
        <EmployeeMyShiftsScreen />
      )}
    </div>
  );
};

const ShiftOptimizerShell: React.FC = () => {
  const { currentUser } = useApp();

  if (!currentUser) {
    return <LoginScreen />;
  }

  return <AuthenticatedShell key={currentUser.id} />;
};

export function App() {
  return (
    <AppProvider>
      <ShiftOptimizerShell />
    </AppProvider>
  );
}

export default App;
