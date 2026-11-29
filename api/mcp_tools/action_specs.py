_STR = {"type": "string"}
_ACTION = {"type": "string", "description": "custom action id (from list_actions) or its exact name"}
_PARAMS = {"type": "object", "additionalProperties": True,
           "description": "action params by label or key, e.g. {\"Strength\": 0.5}; \"random\" keeps a random seed random"}

ACTION_TOOLS: dict[str, tuple[str, dict, list[str], dict]] = {
    "list_actions": (
        "The user's custom actions: workflows of their own wrapped with a name, inputs, params and outputs. "
        "Per action: id, name, description, surface (model: an extra model action:<id> of image, video or audio nodes; "
        "tool: in the toolbar of nodes of its first input's kind and in apply_tool as action:<id>; node: a custom node), "
        "the main prompt, media inputs with kind and whether they are required, params with type, range, choices and default, "
        "and outputs (the first is the result).",
        {}, [], {}),
    "run_action": (
        "Run a custom action on canvas nodes; the result goes into a new node, which is returned and already running when "
        "everything it needs is there (wait_nodes on it), otherwise started false with missing. "
        "inputs: a list of node ids, matched to the action's media inputs by kind in order, with linked text filling the main "
        "prompt, or an object of input label or key -> node id. A tool action with one fitting source makes a node linked from "
        "it like apply_tool; every other run makes a custom node with the inputs linked into it. "
        "prompt fills the main prompt; params set the params.",
        {"action": _ACTION, "inputs": {"description": "a list of node ids, or an object of input label or key -> node id"},
         "params": _PARAMS, "prompt": _STR},
        ["action"], {"approval": "tool"}),
    "custom_action": (
        "Create and manage custom actions. op rules: how actions work and the io format, read it first. "
        "inspect {workflow}: the widgets of an API-format workflow that can be exposed, its output nodes and a suggested io. "
        "save {workflow, name, description?, io?}: store a new action (refused with the problems when it has errors); "
        "save {action, ...}: update one, a new workflow is matched to the bound nodes. delete {action}: remove one.",
        {"op": {"type": "string", "enum": ["rules", "inspect", "save", "delete"]}, "action": _ACTION,
         "workflow": {"type": "object"}, "name": _STR, "description": _STR, "io": {"type": "object"}},
        ["op"], {"timeout": 60.0}),
}
