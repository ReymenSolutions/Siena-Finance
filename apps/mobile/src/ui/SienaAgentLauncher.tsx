import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable } from 'react-native';
import { SienaLogo } from './Logo';
import { usePalette } from './theme';
import { openSienaAgent } from '../features/siena-agent';
export function SienaAgentLauncher(){
 const p=usePalette(),[value]=useState(()=>new Animated.Value(0)),reduced=useRef(true),opening=useRef(false);
 useEffect(()=>{let alive=true;void AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(alive)reduced.current=v;});const subscription=AccessibilityInfo.addEventListener('reduceMotionChanged',v=>{reduced.current=v;});return()=>{alive=false;subscription.remove();value.stopAnimation();};},[value]);
 function open(){if(opening.current)return;opening.current=true;const done=()=>{opening.current=false;openSienaAgent({source:'HOME'});};if(reduced.current){done();return;}Animated.sequence([Animated.timing(value,{toValue:1,duration:200,easing:Easing.out(Easing.cubic),useNativeDriver:Platform.OS!=='web'}),Animated.timing(value,{toValue:0,duration:250,easing:Easing.inOut(Easing.cubic),useNativeDriver:Platform.OS!=='web'})]).start(({finished})=>{if(finished)done();else opening.current=false;});}
 return <Pressable accessibilityRole="button" accessibilityLabel="Abrir Siena Agent" onPress={open} style={{width:44,height:44}}><Animated.View pointerEvents="none" style={{position:'absolute',width:44,height:44,borderRadius:22,backgroundColor:p.accentSoft,opacity:value,transform:[{scale:value.interpolate({inputRange:[0,1],outputRange:[1,1.22]})}]}}/><Animated.View style={{transform:[{scale:value.interpolate({inputRange:[0,1],outputRange:[1,1.04]})}]}}><SienaLogo size={44}/></Animated.View></Pressable>;
}
