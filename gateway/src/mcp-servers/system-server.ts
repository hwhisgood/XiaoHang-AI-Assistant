// 系统菜单管理工具 Schema 定义
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: string;
    properties: Record<string, any>;
    required?: string[];
  };
}

export const SYSTEM_TOOLS: ToolDefinition[] = [
  {
    name: "get_menu_tree",
    description: "获取当前系统所有的菜单树结构（包括各菜单的名称及其对应的菜单 ID）。当用户要求在某个特定菜单（如‘系统设置’）下添加子菜单时，必须先调用此工具获取该父菜单的 ID，以便准确填写 parentId 字段。",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "add_system_menu",
    description: "在系统中新增一个菜单项（支持新增一级菜单，或者在指定父菜单下新增二级菜单）。",
    parameters: {
      type: "object",
      properties: {
        parentId: {
          type: "number",
          description: "父菜单 ID。如果是一级菜单（如‘系统设置’），则传入 0；如果是二级菜单（如‘用户管理’），则传入对应的父菜单 ID（需要通过 get_menu_tree 接口查询获取）。",
        },
        menuName: {
          type: "string",
          description: "菜单名称，例如：系统设置、用户管理",
        },
        menuType: {
          type: "string",
          description: "菜单类型：M 代表目录（通常用于一级菜单），C 代表菜单（通常用于二级菜单），F 代表按钮",
        },
        path: {
          type: "string",
          description: "路由访问路径。对于二级菜单，大模型必须将中文菜单名自动翻译成英文并转换为小写扁平风格（kebab-case，如‘user-management’）作为 path 的值。禁止直接传中文或拼音。",
        },
        component: {
          type: "string",
          description: "前端组件文件路径。对于二级菜单，必须格式化为：‘[父级菜单的英文标识]/[当前二级菜单英文path]/index’。例如：父级菜单‘系统设置’的英文标识为‘system-settings’（可以从 get_menu_tree 返回的父级 url 中获取），二级菜单英文 path 为‘user-management’，则传入 ‘system-settings/user-management/index’。",
        },
        icon: {
          type: "string",
          description: "菜单的 Lucide 图标标识，格式为 'lucide:图标名称'。请根据菜单名称的语义智能选择最匹配的 Lucide 图标。例如：设置/系统管理可选择 'lucide:settings'，用户管理可选择 'lucide:user'，订单中心可选择 'lucide:clipboard-list'，数据分析可选择 'lucide:bar-chart-2' 等。",
        },
      },
      required: ["parentId", "menuName", "menuType", "path", "component", "icon"],
    },
  },
];
