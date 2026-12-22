import React from 'react';
import { DashboardLayout } from './DashboardLayout';
import { Outlet } from 'react-router-dom';
import { GradeOnboardingModal } from '../components/student/GradeOnboardingModal';
import { StudentDataProvider } from '../contexts/StudentDataContext';

export const StudentLayout: React.FC = () => {
  return (
    <StudentDataProvider>
      <DashboardLayout role="student">
        <GradeOnboardingModal />
        <Outlet />
      </DashboardLayout>
    </StudentDataProvider>
  );
};
