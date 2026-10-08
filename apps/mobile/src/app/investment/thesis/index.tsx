import { router } from 'expo-router';
import { useData, useReady } from '../../../data/session';
import { Banner, Button, Card, Loading, Screen, Text } from '../../../ui/primitives';
export default function ThesisList(){const session=useReady();const {data}=useData(async(s)=>({theses:await s.services.investmentIntelligence.listTheses(s.ctx),strategies:await s.services.investmentIntelligence.listStrategies(s.ctx),assets:await s.services.investments.listAssets(s.ctx)}));
if(session.workspace.kind!=='PERSONAL')return <Screen back title="Investment Thesis"><Banner>Solo espacios personales.</Banner></Screen>;
if(!data)return <Screen back title="Investment Thesis"><Loading/></Screen>;
return <Screen back title="Investment Thesis"><Banner>Edición e historial locales. Cambios persistentes requieren confirmación. Abrir = 0 tokens. Borradores offline conservados.</Banner>
{data.theses.map((t)=><Card key={t.id}><Text variant="heading">{data.assets.find((a)=>a.id===t.assetId)?.symbol} · {t.thesisDetails?.content.lifecycleStatus??'LEGACY'}</Text><Text>{t.thesisDetails?.content.summary??t.investmentReasons.join(' · ')}</Text><Button label="Abrir tesis" onPress={()=>router.push({pathname:'/investment/thesis/[thesisId]',params:{thesisId:t.id}})}/></Card>)}
{data.assets.map((a)=><Card key={a.id}><Text>{a.symbol} · {a.currency}</Text><Button label={`Crear tesis ${a.symbol}`} onPress={()=>router.push({pathname:'/investment/thesis/edit',params:{assetId:a.id}})}/></Card>)}
</Screen>;}
