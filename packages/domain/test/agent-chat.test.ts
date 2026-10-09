import { describe, expect, it } from 'vitest';
import { agentEntrySchema, chatResponseSchema, routeChat, educationalAnswer, CHAT_LIMITS, toolInputSchema } from '../src';
const context={entry:{mode:'GENERAL_INVESTMENTS' as const,source:'HOME' as const},selection:null};
describe('Investment Chat contracts',()=>{
 it.each([['¿Qué es RSI?','EDUCATION','INFORMATIONAL'],['¿Cómo está mi portfolio?','PORTFOLIO','ANALYTICAL'],['Crea una alerta si NBIS baja de 180','MONITORING','ACTION_REQUEST'],['Revisa mi tesis','THESIS','ANALYTICAL'],['Ver propuestas','PROPOSALS','ANALYTICAL'],['Revisar oportunidades','OPPORTUNITIES','ANALYTICAL'],['¿Compro NBIS?','ASSET_RESEARCH','ANALYTICAL']])('routes %s deterministically',(text,domain,intent)=>{expect(routeChat(text,context)).toMatchObject({domain,intent});});
 it('ambiguous text asks for clarification; no classification grants permission',()=>{expect(routeChat('Ayúdame',context).clarification).not.toBeNull();expect(agentEntrySchema.safeParse({source:'HOME',userId:'other'}).success).toBe(false);expect(toolInputSchema.safeParse({assetId:'invented'}).success).toBe(false);});
 it('retains approved limits and deterministic education without personal data',()=>{expect(CHAT_LIMITS).toMatchObject({maxToolCalls:6,maxRounds:2,maxParallelReads:3,timeoutMs:90000,maxInput:14000,maxOutput:4000});expect(educationalAnswer('Qué es P/E')).toContain('ganancias');expect(educationalAnswer('Qué es drawdown')).toContain('máximo');});
 it('rejects free-form write actions and invented response fields',()=>{expect(chatResponseSchema.safeParse({schemaVersion:1,text:'ok',executeTrade:true}).success).toBe(false);});
});
