// 只放行已核对的查询和分析工具。新工具默认不进入只读模式。
export const queryTools = [
  "character_list", "character_get", "lore_list", "lore_get", "outline_list",
  "foreshadowing_list", "chapter_get", "detect_entities", "project_info",
  "storyline_list", "rule_list", "style_get", "analyze_chapter", "analyze_relationships",
];
export function canQuery(name: string) { return queryTools.includes(name); }
