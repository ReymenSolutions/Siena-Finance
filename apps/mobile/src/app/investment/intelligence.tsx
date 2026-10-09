import { openSienaAgent } from '../../features/siena-agent';
import { router } from 'expo-router';
import { useReady } from '../../data/session';
import { Banner, Button, Card, Screen, Text } from '../../ui/primitives';

export default function InvestmentIntelligence() {
  const session = useReady();
  return <Screen back title="Intelligence">
    {session.workspace.kind !== 'PERSONAL' ? <Banner tone="warning">Intelligence está disponible solo en espacios personales.</Banner> : <>
      <Button label="Ask Siena" onPress={()=>openSienaAgent({source:"INVESTMENTS",workspaceId:session.workspace.id})}/><Card><Text variant="heading">Advanced Intelligence</Text><Text tone="muted">Correlation, escenarios hipotéticos, allocation e historia con datos compatibles.</Text><Button label="Advanced" onPress={()=>router.push('/investment/advanced')}/><Button label="Scenarios" onPress={()=>router.push('/investment/scenarios')}/><Button label="Recommendation History" onPress={()=>router.push('/investment/recommendation-history')}/></Card><Card><Text variant="heading">Asset Research</Text><Text tone="muted">Consulta la identidad, datos disponibles y evidencia de un activo. El análisis AI requiere una acción explícita.</Text><Button label="Research" onPress={() => router.push('/investment/research')} /></Card>
      <Card><Text variant="heading">Portfolio Intelligence</Text><Text tone="muted">Cash contable, allocation, exposición y límites deterministas. AI solo mediante acción explícita.</Text><Button label="Portfolio" onPress={() => router.push('/investment/portfolio')} /></Card>
      <Card><Text variant="heading">Investment Thesis</Text><Text tone="muted">Tesis, revisiones inmutables y reevaluación explícita.</Text><Button label="Thesis" onPress={()=>router.push('/investment/thesis')}/></Card>
      <Card><Text variant="heading">Opportunity Scout</Text><Text tone="muted">Universo configurado y evidencia disponible; screening sin AI.</Text><Button label="Opportunities" onPress={()=>router.push('/investment/opportunities')}/></Card>
      <Card><Text variant="heading">Alerts / Monitoring</Text><Text tone="muted">Reglas explícitas y evidencia determinista. Sin AI automática.</Text><Button label="Alerts / Monitoring" onPress={()=>router.push('/investment/monitoring')}/></Card>
      <Banner>Evaluación de desarrollo con FMP Basic. Los datos premium y las recomendaciones pueden estar no disponibles.</Banner>
    </>}
  </Screen>;
}
