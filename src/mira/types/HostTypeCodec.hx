package mira.types;

import mira.MiraError;

// Manifest types serialize the existing Type algebra. Explicit outer forall
// binds template variables; negative IDs never overlap checker inference IDs.
// No evaluation, host reflection, or implicit Dynamic.
class HostTypeCodec {
    static function invalid(path:String, message:String):Dynamic {
        throw new MiraError("Host type " + path + ": " + message, null, "host_type_error");
    }

    public static function decode(value:Dynamic,path:String,depth:Int = 0,?variables:Map<String,Int>):Type {
        if (depth > 32) return invalid(path,"type nesting exceeds 32");
        if (Std.isOfType(value,String)) {
            return switch (cast(value,String)) {
                case "Number": NumberType;
                case "Text": TextType;
                case "Boolean": BooleanType;
                default: invalid(path,"unknown primitive " + value);
            };
        }
        if (value == null || !Reflect.isObject(value) || Std.isOfType(value,Array))
            return invalid(path,"expected a primitive or type object");
        final keys = Reflect.fields(value);
        if (keys.length == 1 && Reflect.hasField(value,"var")) {
            final name:Dynamic = Reflect.field(value,"var");
            if (!Std.isOfType(name,String) || variables == null || !variables.exists(cast name))
                return invalid(path,"unbound type variable");
            return Variable(variables.get(cast name));
        }
        if (keys.length == 1 && Reflect.hasField(value,"list"))
            return ListType(decode(Reflect.field(value,"list"),path+".list",depth+1,variables));
        if (keys.length == 1 && Reflect.hasField(value,"record")) {
            final fields:Dynamic = Reflect.field(value,"record");
            if (fields == null || !Reflect.isObject(fields) || Std.isOfType(fields,Array) || Std.isOfType(fields,String))
                return invalid(path,"record must contain a field map");
            final result = new Map<String,Type>();
            for (key in Reflect.fields(fields))
                result.set(key,decode(Reflect.field(fields,key),path+".record."+key,depth+1,variables));
            return RecordType(result,null);
        }
        if (keys.length == 2 && Reflect.hasField(value,"parameters") && Reflect.hasField(value,"result")) {
            final args:Dynamic = Reflect.field(value,"parameters");
            if (!Std.isOfType(args,Array)) return invalid(path,"parameters must be an array");
            final items:Array<Dynamic> = cast args;
            return FunctionType([for (i in 0...items.length) decode(items[i],path+".parameters["+i+"]",depth+1,variables)],
                decode(Reflect.field(value,"result"),path+".result",depth+1,variables));
        }
        return invalid(path,"expected list, record or parameters/result");
    }

    public static function read(input:Dynamic,values:Array<String>,callables:Array<String>,selectors:Array<String>):Map<String,Type> {
        final result = new Map<String,Type>();
        if (input == null) return result;
        if (!Reflect.isObject(input) || Std.isOfType(input,Array) || Std.isOfType(input,String))
            return invalid("types","expected a name-to-type object");
        for (name in Reflect.fields(input)) {
            if (values.indexOf(name) < 0 && callables.indexOf(name) < 0 && selectors.indexOf(name) < 0)
                return invalid(name,"name is not registered");
            final raw:Dynamic = Reflect.field(input,name);
            final callable = callables.indexOf(name) >= 0 || selectors.indexOf(name) >= 0;
            final type = if (raw != null && Reflect.isObject(raw) && Reflect.hasField(raw,"forall")) {
                if (!callable || Reflect.fields(raw).length != 3 || !Reflect.hasField(raw,"parameters") || !Reflect.hasField(raw,"result"))
                    return invalid(name,"forall is only allowed on a top-level callable signature");
                final binders:Dynamic = Reflect.field(raw,"forall");
                if (!Std.isOfType(binders,Array)) return invalid(name,"forall requires a list of variable names");
                final items:Array<Dynamic> = cast binders;
                if (items.length == 0 || items.length > 32) return invalid(name,"forall requires 1 to 32 variables");
                final variables = new Map<String,Int>();
                for (i in 0...items.length) {
                    final item = items[i];
                    if (!Std.isOfType(item,String)) return invalid(name,"invalid type variable name");
                    final variable:String = cast item;
                    if (!~/^[A-Za-z_][A-Za-z_0-9]*$/.match(variable) || variables.exists(variable))
                        return invalid(name,"invalid or duplicate type variable "+variable);
                    variables.set(variable,-1-i);
                }
                decode({parameters:Reflect.field(raw,"parameters"),result:Reflect.field(raw,"result")},name,0,variables);
            } else decode(raw,name);
            if (callables.indexOf(name) >= 0 || selectors.indexOf(name) >= 0) {
                switch (type) {
                    case FunctionType(args,_):
                        if (selectors.indexOf(name) >= 0 && args.length != name.split(":").length-1)
                            return invalid(name,"selector arity mismatch");
                    default: return invalid(name,"callable requires a function type");
                }
            }
            result.set(name,type);
        }
        return result;
    }
}
