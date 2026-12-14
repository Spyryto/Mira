package mira;

import mira.lex.Lexer;
import mira.lex.Token;
import mira.lex.Token.TokenKind;
import mira.syntax.Definition;
import mira.syntax.AliasTemplate;
import mira.syntax.DefinitionParser;
import mira.syntax.ModuleSections;
import mira.syntax.ModulePath;
import mira.syntax.ContractModule;
import mira.syntax.ModuleImport;
import mira.syntax.PublicSignature;
import mira.types.TypeVisibility;
import mira.types.Type;
import mira.resolve.ModuleIdentity;
import mira.resolve.ImportBinding;
import mira.resolve.ProviderBindings;

// File resolution belongs to the host. The compiler never accesses the
// filesystem or network, and each source retains its own token coordinates.
class Modules {
    public static function collect(source:String, ?read:String->Null<String>,
        ?entry:String, ?types:Map<String,mira.types.Type>,
        ?moduleTypes:Map<String,Map<String,mira.types.Type>>,
        ?publicTypes:Map<String,Array<String>>, ?bindings:Map<String,Array<ImportBinding>>, ?visibility:TypeVisibility, ?reexports:Map<String,Array<Dynamic>>, ?moduleEdges:Array<Dynamic>, ?providers:ProviderBindings, allowContracts:Bool = true, allowUnbound:Bool = false, ?abstractModules:Array<String>, ?aliases:Map<String,AliasTemplate>, ?moduleAliases:Map<String,Map<String,AliasTemplate>>, ?publicTypeAliases:Map<String,Map<String,AliasTemplate>>, ?metaDeclarations:(String,Map<String,mira.types.Type>,Map<String,mira.syntax.AliasTemplate>,mira.types.TypeVisibility,Array<Definition>,Token)->Array<Definition>):Array<Definition> {
        if (types == null) types = new Map<String,mira.types.Type>();
        if (aliases == null) aliases = new Map<String,AliasTemplate>();
        if (moduleAliases == null) moduleAliases = new Map<String,Map<String,AliasTemplate>>();
        if (publicTypeAliases == null) publicTypeAliases = new Map<String,Map<String,AliasTemplate>>();
        if (moduleTypes == null) moduleTypes = new Map<String,Map<String,mira.types.Type>>();
        if (publicTypes == null) publicTypes = new Map<String,Array<String>>();
        if (bindings == null) bindings = new Map<String,Array<ImportBinding>>();
        if (visibility == null) visibility = new TypeVisibility();
        final exportedSymbols = new Map<String,Map<String,Definition>>();
        final contractExports = new Map<String,Map<String,Definition>>();
        final implementedContracts = new Map<String,String>();
        final contractSections = new Map<String,ModuleSections>();
        if (reexports == null) reexports = new Map<String,Array<Dynamic>>();
        final loaded = new Map<String, Bool>();
        final stack:Array<String> = entry == null ? [] : [entry];
        final definitions:Array<Definition> = [];
        var count = 0;
        var size = source.length;
        function visit(text:String, file:Null<String>):Void {
            var tokens = new Lexer(text, file).tokenize();
            var offset = 0;
            var modulePath:Null<String> = null;
            // The header is a logical identity, unrelated to the resolver's file key.
            // Preserve legacy multiword definitions such as "module name = ...".
            var header = tokens[0].kind == Word && tokens[0].value == "module" && tokens[1].kind == Word;
            if (header) {
                var cursor = 1;
                while (tokens[cursor].kind != End && !tokens[cursor].isSymbol(";")) {
                    if (tokens[cursor].isSymbol("=") || tokens[cursor].isSymbol(":") || tokens[cursor].isSymbol("::") || tokens[cursor].isSymbol(":=")
                        || tokens[cursor].isSymbol("(")) { header = false; break; }
                    cursor++;
                }
            }
            if (header) {
                final anchor = tokens[0];
                final declared = ModulePath.read(tokens,1);
                modulePath = declared.path;
                offset = declared.next;
                if (providers != null && providers.exists(modulePath))
                    throw new MiraError("Concrete module conflicts with configured contract path " + modulePath,anchor);
                if (moduleTypes.exists(modulePath))
                    throw new MiraError("Duplicate module " + modulePath,anchor);
                moduleTypes.set(modulePath,new Map<String,mira.types.Type>());
                moduleAliases.set(modulePath,new Map<String,AliasTemplate>());
                publicTypeAliases.set(modulePath,new Map<String,AliasTemplate>());
            }
            var sections:Null<ModuleSections> = null;
            var publicEnd = -1;
            var inheritedContract:Null<String> = null;
            // Only the selected provider realizes the contract's nominal identities.
            // Other concrete implementations retain distinct private instances.
            var interfaceIdentity:Null<String> = modulePath;
            final implementationIdentities = new Map<String,String>();
            final publicAliases = new Map<String,mira.types.Type>();
            final privateAliases = new Map<String,mira.types.Type>();
            final publicImportedAliases = new Map<String,AliasTemplate>();
            final privateImportedAliases = new Map<String,AliasTemplate>();
            final forwardedAliasNames = new Map<String,Bool>();
            final imported:Array<ImportBinding> = [];
            final aliasNames = new Map<String,Bool>();
            final forwarded = new Map<String,Definition>();
            final forwardedTypes:Array<String> = [];
            final forwardedInfo:Array<Dynamic> = [];
            if (modulePath != null) {
                publicTypes.set(modulePath,[]);
                // Recognize implements only in the header position. Ordinary
                // discursive definitions named "implements ..." remain legal.
                if (tokens[offset].kind == Word && tokens[offset].value == "implements"
                    && tokens[offset+1].kind == Word) {
                    var cursor = offset+1;
                    while (tokens[cursor].kind != End && !tokens[cursor].isSymbol(";")) cursor++;
                    if (tokens[cursor].isSymbol(";") && tokens[cursor+1].kind == Word
                        && tokens[cursor+1].value == "implementation") {
                        final anchor = tokens[offset];
                        if (!allowContracts) throw new MiraError("Module contracts require checked compilation",anchor);
                        final declaration = ModulePath.read(tokens,offset+1);
                        inheritedContract = declaration.path;
                        if (inheritedContract == modulePath) throw new MiraError("Module cannot implement itself",anchor);
                        if (!contractSections.exists(inheritedContract)) {
                            if (read == null) throw new MiraError("No module resolver for contract " + inheritedContract,anchor);
                            if (++count > 128) throw new MiraError("Module graph limit exceeded",anchor);
                            final contractSource = read(inheritedContract);
                            if (contractSource == null) throw new MiraError("Contract module not found: " + inheritedContract,anchor);
                            size += contractSource.length;
                            if (size > 2000000) throw new MiraError("Module source size limit exceeded",anchor);
                            contractSections.set(inheritedContract,ContractModule.read(contractSource,inheritedContract));
                        }
                        sections = contractSections.get(inheritedContract);
                        implementedContracts.set(modulePath,inheritedContract);
                        final selection = providers == null ? null : providers.get(inheritedContract);
                        if (selection != null && selection.signatures == null && selection.provider == modulePath)
                            interfaceIdentity = inheritedContract;
                        offset = declaration.next + 1;
                        // Resolve inherited type imports with original tokens.
                        publicEnd = offset + sections.imports.length;
                        tokens = tokens.slice(0,offset).concat(sections.imports).concat(tokens.slice(offset));
                        if (moduleEdges != null) moduleEdges.push({from:modulePath,to:inheritedContract,kind:"implements",phase:"interface",line:anchor.line,column:anchor.column,file:anchor.file});
                    }
                }
                if (sections == null && tokens[offset].kind == Word && tokens[offset].value == "interface") {
                    sections = new ModuleSections(tokens,offset,false,true);
                    if (sections.isAbstract) {
                        if (!allowUnbound) throw new MiraError("Expected implementation section or selected provider for contract " + modulePath,tokens[offset]);
                        ContractModule.validate(sections,tokens[offset]);
                        if (abstractModules != null) abstractModules.push(modulePath);
                    }
                    publicEnd = offset + sections.imports.length;
                    tokens = tokens.slice(0,offset).concat(sections.imports).concat(tokens.slice(sections.bodyOffset));
                }
            }
            while (tokens[offset].kind == Word && (tokens[offset].value == "import" || (modulePath != null && tokens[offset].value == "export" && offset < publicEnd))
                && (tokens[offset + 1].kind == Text || (modulePath != null && tokens[offset + 1].kind == Word))) {
                final origin = tokens[offset];
                final forwarding = origin.value == "export";
                if (forwarding && tokens[offset+1].kind == Text) throw new MiraError("Re-export requires a logical module path",origin);
                if (tokens[offset+1].kind != Text) {
                    final isPublic = offset < publicEnd;
                    final directive = new ModuleImport(tokens,offset);
                    offset = directive.next;
                    final service = directive.path;
                    final selection = providers == null ? null : providers.get(service);
                    final path = selection == null ? service : selection.provider;
                    if (moduleEdges != null) moduleEdges.push({from:modulePath,to:path,kind:forwarding ? "export" : "import",phase:isPublic ? "interface" : "implementation",wildcard:directive.wildcard,names:[for (item in directive.names) {name:item.name,alias:item.alias}],line:origin.line,column:origin.column,file:origin.file,contract:selection == null ? null : service});
                    if (!exportedSymbols.exists(path)) {
                        if (moduleTypes.exists(path))
                            throw new MiraError("Import cycle involving " + path,origin);
                        if (read == null) throw new MiraError("No module resolver for " + path,origin);
                        if (++count > 128 || stack.length >= 32)
                            throw new MiraError("Module graph limit exceeded",origin);
                        var dependency:Null<String>;
                        try { dependency = read(path); }
                        catch (e:Dynamic) { throw new MiraError("Cannot read module " + path + ": " + Std.string(e),origin); }
                        if (dependency == null) throw new MiraError("Module not found: " + path,origin);
                        size += dependency.length;
                        if (size > 2000000) throw new MiraError("Module source size limit exceeded",origin);
                        stack.push(path);
                        visit(dependency,path);
                        stack.pop();
                        if (!exportedSymbols.exists(path))
                            throw new MiraError("Module declaration does not match requested path " + path,origin);
                    }
                    var exported = exportedSymbols.get(path);
                    var availableTypes = publicTypes.get(path);
                    var availableAliases = publicTypeAliases.get(path);
                    if (selection != null && selection.signatures == null) {
                        if (implementedContracts.get(path) != service)
                            throw new MiraError("Provider " + path + " must implement contract " + service,origin);
                        // The inherited interface is already the entire public API.
                    } else if (selection != null) {
                        if (!contractExports.exists(service)) {
                            final restricted = new Map<String,Definition>();
                            for (signature in selection.signatures) {
                                final d = exported.get(signature.name);
                                if (d == null || d.modulePath != path)
                                    throw new MiraError("Contract symbol not publicly defined by " + path + ": " + signature.name,origin);
                                signature.apply(d);
                                restricted.set(signature.name,d);
                            }
                            contractExports.set(service,restricted);
                        }
                        exported = contractExports.get(service);
                        availableTypes = [];
                        availableAliases = new Map<String,AliasTemplate>();
                    }
                    final requested = directive.names.copy();
                    if (directive.wildcard) {
                        final all = [for (name in exported.keys()) name].concat(availableTypes).concat([for (name in availableAliases.keys()) name]);
                        all.sort(Reflect.compare);
                        for (name in all) requested.push({name:name,alias:name,origin:origin});
                    }
                    for (item in requested) {
                        final d = exported.get(item.name);
                        final isAlias = availableAliases.exists(item.name);
                        final isType = isAlias || availableTypes.indexOf(item.name) >= 0;
                        if (isPublic && sections != null && (sections.isAbstract || inheritedContract != null) && !isType)
                            throw new MiraError("Independent contract imports types only: " + item.name,item.origin);
                        if (d != null && isType) throw new MiraError("Ambiguous imported symbol " + item.name,item.origin);
                        if (d == null && !isType) throw new MiraError("Symbol not exported by " + service + ": " + item.name,item.origin);
                        if (aliasNames.exists(item.alias)) throw new MiraError("Duplicate imported name " + item.alias,item.origin);
                        aliasNames.set(item.alias,true);
                        if (isType) {
                            if (["Number","Integer","Text","Boolean"].indexOf(item.alias) >= 0)
                                throw new MiraError("Reserved imported type name " + item.alias,item.origin);
                            if (isAlias) {
                                final original = availableAliases.get(item.name);
                                final template:AliasTemplate = {arity:original.arity,body:visibility.view(original.body,modulePath)};
                                (isPublic ? publicImportedAliases : privateImportedAliases).set(item.alias,template);
                                if (forwarding) {
                                    forwardedAliasNames.set(item.alias,true);
                                    forwardedInfo.push({name:item.alias,kind:"typeAlias",target:ModuleIdentity.qualify(path,item.name)});
                                }
                                continue;
                            }
                            final type = visibility.view(moduleTypes.get(path).get(item.name),modulePath);
                            (isPublic ? publicAliases : privateAliases).set(item.alias,type);
                            if (forwarding) {
                                forwardedTypes.push(item.alias);
                                final identity = switch (type) {
                                    case NamedType(name,_) | OpaqueType(name,_) | ParametricNamedType(name,_,_) | SumType(name,_,_) | SumReference(name,_,_): name;
                                    default: throw new MiraError("Expected nominal re-export type",item.origin);
                                };
                                forwardedInfo.push({name:item.alias,kind:"type",target:identity,opaque:visibility.opaqueNames.exists(identity)});
                            }
                        } else {
                            final binding = new ImportBinding(item.alias,d,item.origin);
                            imported.push(binding);
                            if (forwarding) {
                                forwarded.set(item.alias,d);
                                forwardedInfo.push({name:item.alias,kind:d.isFunction() ? "selector" : "value",target:binding.canonicalName()});
                            }
                        }
                    }
                    continue;
                }
                final path = tokens[offset + 1].value;
                if (moduleEdges != null) moduleEdges.push({from:modulePath,to:path,kind:"file",phase:offset < publicEnd ? "interface" : "implementation",line:origin.line,column:origin.column,file:origin.file});
                if (!tokens[offset + 2].isSymbol(";"))
                    throw new MiraError("Expected ; after import", origin);
                offset += 3;
                if (!~/^([A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.mira$/.match(path))
                    throw new MiraError("Invalid module path: " + path, origin);
                if (stack.indexOf(path) >= 0)
                    throw new MiraError("Import cycle: " + stack.concat([path]).join(" -> "), origin);
                if (loaded.exists(path)) continue;
                if (read == null) throw new MiraError("No module resolver for " + path, origin);
                if (++count > 128 || stack.length >= 32)
                    throw new MiraError("Module graph limit exceeded", origin);
                var dependency:Null<String>;
                try {
                    dependency = read(path);
                } catch (e:Dynamic) {
                    throw new MiraError("Cannot read module " + path + ": " + Std.string(e), origin);
                }
                if (dependency == null) throw new MiraError("Module not found: " + path, origin);
                size += dependency.length;
                if (size > 2000000) throw new MiraError("Module source size limit exceeded", origin);
                stack.push(path);
                visit(dependency, path);
                stack.pop();
                loaded.set(path, true);
            }
            final localTypes = modulePath == null ? types : moduleTypes.get(modulePath);
            final localAliases = modulePath == null ? aliases : moduleAliases.get(modulePath);
            for (name => template in publicImportedAliases) localAliases.set(name,template);
            function publishAliases():Void {
                if (modulePath == null) return;
                final exposed = publicTypeAliases.get(modulePath);
                for (name => template in localAliases)
                    if (!publicImportedAliases.exists(name) || forwardedAliasNames.exists(name)) exposed.set(name,template);
            }
            if (sections != null && sections.isAbstract && inheritedContract == null) {
                for (name => type in publicAliases) localTypes.set(name,type);
                final abstractDefinitions = ContractModule.elaborate(sections,modulePath,localTypes,visibility,localAliases);
                final exported = new Map<String,Definition>();
                for (d in abstractDefinitions) {
                    if (aliasNames.exists(d.isFunction() ? d.selector() : d.name))
                        throw new MiraError("Imported name conflicts with local declaration " + (d.isFunction() ? d.selector() : d.name),d.origin);
                    definitions.push(d);
                    exported.set(d.isFunction() ? d.selector() : d.name,d);
                }
                publishAliases();
                for (template in publicTypeAliases.get(modulePath)) visibility.requirePublic(template.body,tokens[offset],t -> t);
                publicTypes.set(modulePath,[for (name in localTypes.keys()) if (!publicAliases.exists(name)) name]);
                publicTypes.get(modulePath).sort(Reflect.compare);
                for (name in publicTypes.get(modulePath)) visibility.requirePublic(localTypes.get(name),tokens[offset],t -> t);
                exportedSymbols.set(modulePath,exported);
                reexports.set(modulePath,[]);
                bindings.set(modulePath,[]);
                return;
            }
            final local:Array<Definition> = [];
            final signatures:Array<PublicSignature> = [];
            var signatureTypes:Map<String,Type> = null;
            var signatureAliases:Map<String,AliasTemplate> = null;
            final opaque = new Map<String,Int>();
            final opaqueOrigins = new Map<String,Token>();
            final explicitSignatures:Array<Array<Token>> = [];
            final implementation = tokens.slice(offset);
            if (modulePath != null && tokens[offset].kind == Word && tokens[offset].value == "export" && tokens[offset+1].kind == Word)
                throw new MiraError("Re-exports belong in the interface",tokens[offset]);
            for (name => type in publicAliases) localTypes.set(name,type);
            if (sections != null) {
                final headers = DefinitionParser.typeHeaders(implementation);
                function reserve(name:String,arity:Int,origin:Token):Void {
                    if (opaque.exists(name) || localTypes.exists(name) || privateAliases.exists(name) || localAliases.exists(name) || privateImportedAliases.exists(name))
                        throw new MiraError("Duplicate or conflicting opaque type " + name,origin);
                    if (headers.get(name) != arity)
                        throw new MiraError("Opaque type parameter count mismatch for " + name,origin);
                    opaque.set(name,arity);
                    opaqueOrigins.set(name,origin);
                    final identity = ModuleIdentity.qualify(interfaceIdentity,name);
                    implementationIdentities.set(name,identity);
                    visibility.markOpaque(identity);
                    if (interfaceIdentity != modulePath) visibility.grantRepresentation(identity,modulePath);
                    localTypes.set(name,OpaqueType(identity,[for (i in 0...arity) Variable(-i-1)]));
                }
                if (inheritedContract != null) {
                    final classified = ContractModule.classify(sections);
                    for (header in classified.headers) {
                        if (!headers.exists(header.name))
                            throw new MiraError("Missing abstract type implementation " + header.name,header.origin);
                        reserve(header.name,header.arity,header.origin);
                    }
                    for (item in classified.signatures) explicitSignatures.push(item);
                } else {
                for (reference in sections.references)
                    if (headers.exists(reference.name)) reserve(reference.name,0,reference.origin);
                for (item in sections.signatures) {
                    final opening = DefinitionParser.topLevel(item,"(");
                    if (opening > 0 && DefinitionParser.topLevel(item,"::") < 0) {
                        final name = ModuleSections.reference(item.slice(0,opening));
                        if (headers.exists(name)) {
                            final header = DefinitionParser.typeHeader(item,localTypes);
                            reserve(name,header.parameters.length,item[0]);
                            continue;
                        }
                    }
                    explicitSignatures.push(item);
                }
                }
                final constructors = DefinitionParser.parse(sections.typeTokens,localTypes,interfaceIdentity,null,null,localAliases);
                publishAliases();
                signatureAliases = localAliases.copy();
                for (name in localTypes.keys()) if (!publicAliases.exists(name) || forwardedTypes.indexOf(name) >= 0) publicTypes.get(modulePath).push(name);
                publicTypes.get(modulePath).sort(Reflect.compare);
                signatureTypes = localTypes.copy();
                // A direct representation alias through a forward opaque reference
                // can form a cycle. Nested record/list/sum references are finite.
                for (name in publicTypes.get(modulePath)) switch (localTypes.get(name)) {
                    case NamedType(_,OpaqueType(other,_)) if (visibility.ownerOf(other) == modulePath):
                        throw new MiraError("Direct public representation alias to local opaque type is not supported: " + name,tokens[offset]);
                    default:
                }
                for (name in opaque.keys()) localTypes.remove(name);
                for (d in constructors) {
                    d.isExported = true;
                    local.push(d);
                }
            }
            for (name => type in privateAliases) {
                if (localTypes.exists(name) || localAliases.exists(name)) throw new MiraError("Imported type conflicts with local type " + name,tokens[offset]);
                localTypes.set(name,type);
            }
            for (name => template in privateImportedAliases) {
                if (localTypes.exists(name) || localAliases.exists(name)) throw new MiraError("Imported type alias conflicts with local type " + name,tokens[offset]);
                localAliases.set(name,template);
            }
            for (d in DefinitionParser.parse(implementation,localTypes,modulePath,implementationIdentities,modulePath == null ? definitions : null,localAliases))
                local.push(d);
            // Opt-in trusted declaration ingress before exports, imports by
            // dependents and symbol scopes. No parser or language extension.
            if (metaDeclarations != null && modulePath != null && sections != null && inheritedContract == null)
                for (d in metaDeclarations(modulePath,localTypes,localAliases,visibility,local,tokens[0])) local.push(d);
            if (sections != null) {
                final byName = new Map<String,Definition>();
                for (d in local) if (!d.isStatement) byName.set(d.isFunction() ? d.selector() : d.name,d);
                for (name => arity in opaque) {
                    if (byName.exists(name)) throw new MiraError("Ambiguous value or type export " + name,opaqueOrigins.get(name));
                    final type = localTypes.get(name);
                    if (type == null) throw new MiraError("Missing opaque type implementation " + name,opaqueOrigins.get(name));
                    visibility.defineOpaque(implementationIdentities.get(name),type);
                    signatureTypes.set(name,type);
                }
                for (reference in sections.references) {
                    if (opaque.exists(reference.name)) continue;
                    final d = byName.get(reference.name);
                    if (localAliases.exists(reference.name)) throw new MiraError("Type alias must be declared in interface, not exported by reference: " + reference.name,reference.origin);
                    if (localTypes.exists(reference.name)) {
                        if (d != null) throw new MiraError("Ambiguous value or type export " + reference.name,reference.origin);
                        if (publicAliases.exists(reference.name) || privateAliases.exists(reference.name))
                            throw new MiraError("Cannot re-export imported type " + reference.name,reference.origin);
                        if (publicTypes.get(modulePath).indexOf(reference.name) >= 0)
                            throw new MiraError("Duplicate interface export " + reference.name,reference.origin);
                        throw new MiraError("Missing opaque type declaration " + reference.name,reference.origin);
                    }
                    if (d == null) throw new MiraError("Unknown interface export " + reference.name,reference.origin);
                    if (d.isExported) throw new MiraError("Duplicate interface export " + reference.name,reference.origin);
                    d.isExported = true;
                }
                publicTypes.get(modulePath).sort(Reflect.compare);
                for (tokens in explicitSignatures) signatures.push(PublicSignature.read(tokens,signatureTypes,signatureAliases));
                for (signature in signatures) {
                    final d = byName.get(signature.name);
                    if (localTypes.exists(signature.name) || localAliases.exists(signature.name))
                        throw new MiraError("Ambiguous value or type export " + signature.name,signature.origin);
                    if (d == null) throw new MiraError("Unknown interface export " + signature.name,signature.origin);
                    if (d.isExported) throw new MiraError("Duplicate interface export " + signature.name,signature.origin);
                    signature.apply(d);
                    d.isExported = true;
                }
                for (d in local) if (d.isExported) switch (d.body) {
                    case Variant(SumType(name,_,_),_,_) if (visibility.opaqueNames.exists(name)):
                        throw new MiraError("Cannot export constructor of opaque type " + name,d.origin);
                    default:
                }
            }
            if (modulePath != null) {
                for (name in localTypes.keys())
                    if (!publicAliases.exists(name) && !privateAliases.exists(name) && publicTypes.get(modulePath).indexOf(name) < 0)
                        visibility.privateNames.set(ModuleIdentity.qualify(modulePath,name),true);
                for (name in publicTypes.get(modulePath))
                    visibility.requirePublic(localTypes.get(name),opaqueOrigins.exists(name) ? opaqueOrigins.get(name) : tokens[offset],t -> t);
                for (d in local) if (!d.isStatement && aliasNames.exists(d.isFunction() ? d.selector() : d.name))
                    throw new MiraError("Imported name conflicts with local declaration " + (d.isFunction() ? d.selector() : d.name),d.origin);
                for (name => template in publicTypeAliases.get(modulePath)) {
                    visibility.requirePublic(template.body,tokens[offset],t -> t);
                    for (d in local) if (!d.isStatement && !d.isFunction() && d.name == name)
                        throw new MiraError("Ambiguous value or type alias export " + name,d.origin);
                }
                // Type aliases and local type declarations cannot silently collide with imported values.
                for (binding in imported) if (localTypes.exists(binding.alias) || localAliases.exists(binding.alias))
                    throw new MiraError("Imported name conflicts with local type " + binding.alias,binding.origin);
                bindings.set(modulePath,imported);
            }
            for (definition in local) {
                if (sections != null && (definition.origin.value == "interface" || definition.origin.value == "implementation"))
                    throw new MiraError("Unexpected module section marker",definition.origin);
                // Detect a misplaced directive independently of host signatures.
                if (definition.isStatement && definition.bodyTokens[0].kind == Word
                    && definition.bodyTokens[0].value == "import"
                    && definition.bodyTokens.length > 1 && definition.bodyTokens[1].kind == Text)
                    throw new MiraError("Imports must precede definitions", definition.origin);
                if (modulePath != null && definition.isStatement && definition.bodyTokens[0].kind == Word
                    && definition.bodyTokens[0].value == "export")
                    throw new MiraError("Re-exports belong in the interface",definition.origin);
                if (file != null && definition.isStatement)
                    throw new MiraError("Imported modules may contain declarations only", definition.origin);
                definition.modulePath = modulePath;
                definition.importedGlobals = [for (binding in imported) if (!binding.target.isFunction()) binding.canonicalName()];
                definitions.push(definition);
            }
            if (modulePath != null) {
                final table = forwarded;
                for (d in local) if (d.isExported) table.set(d.isFunction() ? d.selector() : d.name,d);
                exportedSymbols.set(modulePath,table);
                reexports.set(modulePath,forwardedInfo);
            }
        }
        visit(source, null);
        return definitions;
    }
}
