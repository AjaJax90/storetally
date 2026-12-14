import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Router as WouterRouter, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import AuthCallback from "./pages/AuthCallback";
import CreateStore from "./pages/CreateStore";
import JoinBusiness from "./pages/JoinBusiness";
import StaffApprovals from "./pages/StaffApprovals";
import StaffDashboard from "./pages/StaffDashboard";
import OwnerDashboard from "./pages/OwnerDashboard";
import ManagerDashboard from "./pages/ManagerDashboard";
import RoleDashboardRedirect from "./pages/RoleDashboardRedirect";

function Router() {
  // make sure to consider if you need authentication for certain routes
  return (
    <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <Switch>
        <Route path={"/"} component={Home} />
        <Route path={"/dashboard"} component={RoleDashboardRedirect} />
        <Route path={"/dashboard/owner"} component={OwnerDashboard} />
        <Route path={"/dashboard/manager"} component={ManagerDashboard} />
        <Route path={"/dashboard/staff"} component={StaffDashboard} />
        <Route path={"/auth/callback"} component={AuthCallback} />
        <Route path={"/create-store"} component={CreateStore} />
        <Route path={"/join"} component={JoinBusiness} />
        <Route path={"/dashboard/staff-approvals"} component={StaffApprovals} />
        <Route path={"/staff-dashboard"} component={StaffDashboard} />
        <Route path={"/404"} component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </WouterRouter>
  );
}

// NOTE: About Theme
// - First choose a default theme according to your design style (dark or light bg), than change color palette in index.css
//   to keep consistent foreground/background color across components
// - If you want to make theme switchable, pass `switchable` ThemeProvider and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider
        defaultTheme="light"
        // switchable
      >
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
