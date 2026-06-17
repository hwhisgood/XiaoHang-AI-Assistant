// 对应网关 system-server.ts 的前端 API 代理处理器
// 开源用户需要根据自己系统的真实 API 替换这里的导入与调用逻辑

import axios from 'axios';

// 假定的真实系统 API
const getMenuTreeApi = async () => {
  const res = await axios.get('/api/system/menu/tree');
  return res.data;
};

const addMenuApi = async (data: any) => {
  const res = await axios.post('/api/system/menu', data);
  return res.data;
};

export const systemToolHandlers = {
  // 1. 获取系统菜单管理树结构 (并将其简化以节约大模型 Token)
  async get_menu_tree() {
    const treeRes = await getMenuTreeApi();
    
    // 简化树结构，只保留必要字段传递给大模型，避免消耗大额上下文
    const simplifyTree = (list: any[]): any[] => {
      return list.map((node) => ({
        id: node.id,
        parentId: node.parentId,
        menuName: node.menuName,
        children: node.children && node.children.length > 0 ? simplifyTree(node.children) : undefined,
      }));
    };
    return simplifyTree(treeRes || []);
  },

  // 2. 新增菜单项（含智能前缀拼接与自动斜杠补全）
  async add_system_menu(args: {
    parentId: number;
    menuName: string;
    menuType: string;
    path: string;
    component: string;
    icon?: string;
  }) {
    let finalUrl = '';
    
    // 如果 parentId 为 0 代表是一级菜单，否则自动拼接一级菜单路径为前缀
    if (args.parentId === 0) {
      finalUrl = args.path.startsWith('/') ? args.path : `/${args.path}`;
    } else {
      try {
        const menuTree = await getMenuTreeApi();
        const parentMenu = menuTree.find((item: any) => item.id === args.parentId);
        if (parentMenu && parentMenu.url) {
          const parentUrl = parentMenu.url.endsWith('/') ? parentMenu.url.slice(0, -1) : parentMenu.url;
          const cleanPath = args.path.startsWith('/') ? args.path.slice(1) : args.path;
          finalUrl = `${parentUrl}/${cleanPath}`;
        } else {
          finalUrl = args.path.startsWith('/') ? args.path : `/${args.path}`;
        }
      } catch (error) {
        console.error('获取菜单树失败，无法拼接二级菜单前缀:', error);
        finalUrl = args.path.startsWith('/') ? args.path : `/${args.path}`;
      }
    }

    // 强行确保 url 以 '/' 开头
    if (!finalUrl.startsWith('/')) {
      finalUrl = `/${finalUrl}`;
    }

    const addRes = await addMenuApi({
      parentId: args.parentId,
      menuName: args.menuName,
      menuType: args.menuType,
      path: args.path,
      url: finalUrl, // 传入拼接好的完整菜单地址
      component: args.component,
      icon: args.icon || 'lucide:settings', // 兜底图标
      orderNum: 1, // 默认排序1
      status: 0,   // 默认启用
      visible: 0,  // 0 代表可见/显示
    });

    console.log('成功为系统新增菜单，接口返回结果为:', addRes);
    return addRes || { message: '菜单新增成功' };
  },
};
