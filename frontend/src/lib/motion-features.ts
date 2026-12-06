import { domMax } from "motion/react"

/**
 * motion 的 feature 包单独成一个 chunk，由 main.tsx 在渲染前并行拉取。
 * 同步把 domMax 传给 LazyMotion 不会省任何体积——特性还是被打进主包；
 * 异步加载才能拆出去，而入口本来就要等 i18n 的语言包，两者一起 await
 * 就不会让首屏的入场动画因为特性没到而被跳过。
 *
 * 用 domMax 而不是 domAnimation：ActivePill 的 layoutId 依赖 layout 动画。
 */
export default domMax
